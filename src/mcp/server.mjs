import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

const execFileAsync = promisify(execFile);
const defaultBaseUrl = 'https://funch-thomassen.com/meal-book/';
const userAgent = 'MealBook-MCP/1.0';

class ToolError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function baseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ToolError('MEALBOOK_BASE_URL must be an absolute HTTPS URL.');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      || url.username || url.password || url.search || url.hash) {
    throw new ToolError('MEALBOOK_BASE_URL must use HTTPS, except for local HTTP development, and cannot contain credentials, a query, or a fragment.');
  }

  if (!url.pathname.endsWith('/')) {
    url.pathname += '/';
  }
  return url;
}

async function loadCredentials() {
  const email = process.env.MEALBOOK_ADMIN_EMAIL?.trim();
  const password = process.env.MEALBOOK_ADMIN_PASSWORD;
  if (email && password) {
    return { email, password };
  }
  if (email || password) {
    throw new ToolError('Set both MEALBOOK_ADMIN_EMAIL and MEALBOOK_ADMIN_PASSWORD, or neither.');
  }

  const localAppData = process.env.LOCALAPPDATA;
  const path = localAppData && join(localAppData, 'MealBook', 'mcp-credentials.xml');
  if (process.platform !== 'win32' || !path || !existsSync(path)) {
    throw new ToolError('Meal Book admin credentials are not configured. See the local MCP setup in the README.');
  }

  const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$path = Join-Path (Join-Path $env:LOCALAPPDATA 'MealBook') 'mcp-credentials.xml'
$credential = Import-Clixml -LiteralPath $path
if ($credential -isnot [System.Management.Automation.PSCredential]) { throw 'Invalid credential' }
@{ email = $credential.UserName; password = $credential.GetNetworkCredential().Password } | ConvertTo-Json -Compress
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 65536 }
    );
    const credential = JSON.parse(stdout);
    if (typeof credential.email !== 'string' || !credential.email.trim()
        || typeof credential.password !== 'string' || !credential.password) {
      throw new Error('Invalid credential');
    }
    return { email: credential.email.trim(), password: credential.password };
  } catch {
    throw new ToolError('Could not read the encrypted Meal Book credentials for this Windows account. Re-run the credential setup.');
  }
}

class MealBookApi {
  constructor(url) {
    this.url = url;
    this.token = null;
    this.loginPromise = null;
  }

  async send(path, { method = 'GET', body, token, login = false, subject = 'recipe' } = {}) {
    const headers = { Accept: 'application/json', 'User-Agent': userAgent };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(new URL(path, this.url), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(90000)
      });
    } catch {
      const suffix = method === 'PUT' ? ` The update may have succeeded; check the ${subject} before retrying.` : '';
      throw new ToolError(`Could not reach Meal Book or the request timed out.${suffix}`);
    }

    if (!response.ok) {
      if (login && [400, 401].includes(response.status)) {
        throw new ToolError(`Meal Book admin sign-in failed (HTTP ${response.status}). Check the stored credentials and account sign-in requirements.`, response.status);
      }

      let detail = '';
      if (response.status === 400 && !login) {
        try {
          const problem = await response.json();
          const messages = Object.values(problem.errors ?? {})
            .flat()
            .filter(value => typeof value === 'string');
          if (messages.length) {
            detail = `: ${messages.join('; ').slice(0, 1000)}`;
          } else if (typeof problem.detail === 'string') {
            detail = `: ${problem.detail.slice(0, 1000)}`;
          }
        } catch {
          // A non-JSON error still has a useful HTTP status.
        }
      }
      const suffix = method === 'PUT' && response.status >= 500
        ? ` The update may have succeeded; check the ${subject} before retrying.`
        : '';
      throw new ToolError(`Meal Book request failed (HTTP ${response.status})${detail}.${suffix}`, response.status);
    }

    if (response.status === 204) {
      return null;
    }
    try {
      return await response.json();
    } catch {
      const suffix = method === 'PUT' ? ` The update may have succeeded; check the ${subject} before retrying.` : '';
      throw new ToolError(`Meal Book returned an invalid response.${suffix}`);
    }
  }

  async signIn() {
    const credential = await loadCredentials();
    if (!/^[^@\s\\]+@[^@\s\\]+$/.test(credential.email)) {
      throw new ToolError('The stored admin username must be the email address used to sign in to Meal Book. Update the credentials and try again.');
    }
    const result = await this.send('api/identity/login?useCookies=false', {
      method: 'POST',
      body: credential,
      login: true
    });
    if (typeof result.accessToken !== 'string' || !result.accessToken
        || typeof result.expiresIn !== 'number' || result.expiresIn <= 0) {
      throw new ToolError('Meal Book returned an invalid sign-in response.');
    }
    const user = await this.send('api/auth/me', { token: result.accessToken });
    if (user.isAdmin !== true) {
      throw new ToolError('The configured Meal Book account is not an administrator.');
    }
    this.token = {
      value: result.accessToken,
      expiresAt: Date.now() + Math.max(0, result.expiresIn * 1000 - 30000)
    };
    return this.token.value;
  }

  async accessToken() {
    if (this.token && this.token.expiresAt > Date.now()) {
      return this.token.value;
    }
    if (!this.loginPromise) {
      this.loginPromise = this.signIn().finally(() => {
        this.loginPromise = null;
      });
    }
    return this.loginPromise;
  }

  async request(path, { authenticated = false, ...options } = {}) {
    const token = authenticated ? await this.accessToken() : undefined;
    try {
      return await this.send(path, { ...options, token });
    } catch (error) {
      if (error.status === 401 && this.token?.value === token) {
        this.token = null;
      }
      throw error;
    }
  }
}

const nonBlank = z.string().refine(value => value.trim().length > 0, 'Must not be blank.');
const term = nonBlank.max(80);
const ingredientSchema = z.object({
  ingredientId: z.string().uuid(),
  quantity: z.number().min(0.001).max(1000000),
  unit: nonBlank,
  section: nonBlank,
  notes: z.string().max(500).nullable().optional(),
  excludeFromNutrition: z.boolean().optional()
}).strict();
const writeSchema = z.object({
  name: nonBlank.max(200),
  description: z.string().max(2000).nullable(),
  servings: z.number().int().min(1).max(100),
  prepTimeMinutes: z.number().int().min(0).max(1440),
  cookTimeMinutes: z.number().int().min(0).max(1440),
  mealTypes: z.array(term).max(20),
  courses: z.array(term).max(20),
  cookingMethods: z.array(term).max(20),
  cuisines: z.array(term).max(20),
  caloriesPerServing: z.number().int().min(0).max(10000).nullable(),
  proteinGramsPerServing: z.number().int().min(0).max(1000).nullable(),
  carbohydratesGramsPerServing: z.number().int().min(0).max(1000).nullable(),
  fatGramsPerServing: z.number().int().min(0).max(1000).nullable(),
  isPublished: z.boolean(),
  sourceUrl: z.string().max(2048).nullable(),
  language: z.enum(['en', 'da']),
  tags: z.array(term).max(30),
  ingredients: z.array(ingredientSchema).min(1),
  steps: z.array(nonBlank.max(4000)).min(1).max(100),
  equipment: z.array(nonBlank.max(200)).max(30)
}).strict();
const changesSchema = writeSchema.omit({ isPublished: true }).partial().refine(
  changes => Object.keys(changes).length > 0,
  'Provide at least one change.'
);
const recipeIdSchema = z.string().uuid().describe('Recipe ID returned by search_recipes.');
const revisionSchema = z.string().regex(/^[0-9a-f]{64}$/).describe('Revision from the most recent get_recipe result.');
const writeFields = Object.keys(writeSchema.shape);
const nutritionSchema = z.object({
  basisUnit: z.enum(['g', 'ml']).describe('Whether the per-100 values are per 100 g or per 100 ml.'),
  caloriesPer100: z.number().min(0).max(1000).nullable(),
  proteinPer100: z.number().min(0).max(200).nullable(),
  carbohydratesPer100: z.number().min(0).max(200).nullable(),
  fatPer100: z.number().min(0).max(200).nullable(),
  gramsPerPiece: z.number().min(0.001).max(1000000).nullable()
    .describe('Weight of one piece/clove; enables piece, stk, clove and fed units.'),
  gramsPerMl: z.number().min(0.001).max(100).nullable()
    .describe('Density; converts between weight and volume units such as tsp, tbsp, ml and g.'),
  source: z.string().max(300).nullable(),
  sourceUrl: z.string().url().max(2048).nullable(),
  sourceFoodId: z.string().max(100).nullable()
}).strict();
const nutritionFields = Object.keys(nutritionSchema.shape);
const macroFields = ['caloriesPer100', 'proteinPer100', 'carbohydratesPer100', 'fatPer100'];
const sourceFields = ['source', 'sourceUrl', 'sourceFoodId'];
const completeNutritionSchema = nutritionSchema.superRefine((value, context) => {
  if (value.basisUnit === 'g' && ['proteinPer100', 'carbohydratesPer100', 'fatPer100'].some(field => value[field] > 100)) {
    context.addIssue({ code: 'custom', message: 'Macros per 100 g cannot exceed 100 g.' });
  }
});

function nutritionProfile(value) {
  const result = Object.fromEntries(nutritionFields.map(field => [field, value?.[field] ?? null]));
  result.basisUnit = value?.basisUnit ?? 'g';
  return result;
}

function writableRecipe(recipe) {
  if (!recipe || recipe.isTranslated !== false || recipe.displayLanguage !== recipe.language) {
    throw new ToolError('Meal Book did not return the original recipe language; refusing to edit translated content.');
  }
  const result = Object.fromEntries(writeFields.map(field => [field, recipe[field]]));
  if (recipe.manualNutrition) {
    result.caloriesPerServing = recipe.manualNutrition.calories;
    result.proteinGramsPerServing = recipe.manualNutrition.protein;
    result.carbohydratesGramsPerServing = recipe.manualNutrition.carbohydrates;
    result.fatGramsPerServing = recipe.manualNutrition.fat;
  }
  if (Array.isArray(recipe.ingredients)) {
    result.ingredients = recipe.ingredients.map(({ ingredientId, quantity, unit, section, notes, excludeFromNutrition }) => ({
      ingredientId, quantity, unit, section, notes, excludeFromNutrition
    }));
  }
  return result;
}

function revision(recipeId, recipe) {
  if (typeof recipe?.id !== 'string' || recipe.id.toLowerCase() !== recipeId.toLowerCase()) {
    throw new ToolError('Meal Book returned a different recipe; refusing to edit it.');
  }
  return createHash('sha256')
    .update(JSON.stringify({ recipeId: recipeId.toLowerCase(), recipe: writableRecipe(recipe) }))
    .digest('hex');
}

function result(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function tool(handler) {
  return async args => {
    try {
      return result(await handler(args));
    } catch (error) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: error instanceof ToolError ? error.message : 'Unexpected Meal Book MCP error.'
        }]
      };
    }
  };
}

function createServer(api) {
  const server = new McpServer({ name: 'meal-book', version: '1.0.0' });
  const updates = new Map();
  const readOnly = { readOnlyHint: true, openWorldHint: true };

  server.registerTool('search_recipes', {
    description: 'Search published recipes and/or drafts. Results are summaries; use get_recipe before editing.',
    inputSchema: z.object({
      query: z.string().max(200).optional().describe('Name, description, or ingredient search; omit to list recipes.'),
      status: z.enum(['all', 'published', 'drafts']).optional().describe('Default: all. Drafts require admin sign-in.'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum results, default 30.')
    }).strict(),
    annotations: readOnly
  }, tool(async ({ query = '', status = 'all', limit = 30 }) => {
    const search = query.trim();
    const params = new URLSearchParams();
    if (search) {
      params.set('search', search);
    }
    const [published, drafts] = await Promise.all([
      status === 'drafts' ? [] : api.request(`api/recipes${params.size ? `?${params}` : ''}`),
      status === 'published' ? [] : api.request('api/recipes/admin/drafts', { authenticated: true })
    ]);
    if (!Array.isArray(published) || !Array.isArray(drafts)) {
      throw new ToolError('Meal Book returned an invalid recipe list.');
    }
    const needle = search.toLocaleLowerCase();
    const matchingDrafts = drafts.filter(recipe => !needle
      || [recipe.name, recipe.description, ...(recipe.ingredients ?? []).map(item => item.name)]
        .some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(needle)));
    const recipes = [...published, ...matchingDrafts]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ id, name, description, isPublished, language, servings }) => ({
        id, name, description, isPublished, language, servings
      }));
    return { total: recipes.length, recipes: recipes.slice(0, limit) };
  }));

  server.registerTool('get_recipe', {
    description: 'Get a complete recipe in its original language and its revision. Supports published recipes and drafts.',
    inputSchema: z.object({ recipeId: recipeIdSchema }).strict(),
    annotations: readOnly
  }, tool(async ({ recipeId }) => {
    const recipe = await api.request(`api/recipes/${recipeId}`, { authenticated: true });
    return { recipe, revision: revision(recipeId, recipe) };
  }));

  server.registerTool('find_ingredients', {
    description: 'Search the ingredient catalog by English or Danish name; use the returned IDs when editing ingredients.',
    inputSchema: z.object({
      query: nonBlank.max(200),
      limit: z.number().int().min(1).max(100).optional()
    }).strict(),
    annotations: readOnly
  }, tool(async ({ query, limit = 30 }) => {
    const ingredients = await api.request('api/ingredients');
    if (!Array.isArray(ingredients)) {
      throw new ToolError('Meal Book returned an invalid ingredient catalog.');
    }
    const needle = query.trim().toLocaleLowerCase();
    const matches = ingredients.filter(item =>
      [item.nameEn, item.nameDa].some(name => typeof name === 'string' && name.toLocaleLowerCase().includes(needle)));
    return { total: matches.length, ingredients: matches.slice(0, limit) };
  }));

  server.registerTool('search_nutrition_dataset', {
    description: 'Search the bundled DTU Danish food composition dataset (English or Danish names) for nutrition values per 100 g/ml. Use a returned food id with set_ingredient_nutrition.',
    inputSchema: z.object({
      query: nonBlank.max(200),
      limit: z.number().int().min(1).max(100).optional()
    }).strict(),
    annotations: readOnly
  }, tool(async ({ query, limit = 20 }) => {
    const params = new URLSearchParams({ query: query.trim(), limit: String(limit) });
    const dataset = await api.request(`api/nutrition/dataset?${params}`, { authenticated: true });
    if (!Array.isArray(dataset?.foods)) {
      throw new ToolError('Meal Book returned an invalid nutrition dataset response.');
    }
    return { dataset: dataset.name, citation: dataset.citation, foods: dataset.foods };
  }));

  server.registerTool('set_ingredient_nutrition', {
    description: 'Set nutrition and unit conversions for a catalog ingredient. Recipe nutrition is calculated from these values. Optionally start from a DTU dataset food; supplied nutrition fields override the starting values (dataset food, else the current profile), and omitted fields are kept. Existing gramsPerPiece/gramsPerMl are kept unless overridden. Changes go live immediately.',
    inputSchema: z.object({
      ingredientId: z.string().uuid().describe('Ingredient ID returned by find_ingredients.'),
      datasetFoodId: z.string().trim().min(1).max(100).optional()
        .describe('Food id returned by search_nutrition_dataset.'),
      nutrition: nutritionSchema.partial().optional()
        .describe('Fields to set. Use null to clear a field.')
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }
  }, tool(async ({ ingredientId, datasetFoodId, nutrition = {} }) => {
    if (!datasetFoodId && Object.keys(nutrition).length === 0) {
      throw new ToolError('Provide datasetFoodId or at least one nutrition field.');
    }
    const findIngredient = async () => {
      const ingredients = await api.request('api/ingredients');
      if (!Array.isArray(ingredients)) {
        throw new ToolError('Meal Book returned an invalid ingredient catalog.');
      }
      return ingredients.find(item => typeof item.id === 'string' && item.id.toLowerCase() === ingredientId.toLowerCase());
    };
    const current = await findIngredient();
    if (!current) {
      throw new ToolError('Ingredient not found. Use find_ingredients to get a valid ID.');
    }
    const previous = current.nutrition ? nutritionProfile(current.nutrition) : null;

    let base = previous ?? nutritionProfile(null);
    if (datasetFoodId) {
      const params = new URLSearchParams({ query: datasetFoodId, limit: '100' });
      const dataset = await api.request(`api/nutrition/dataset?${params}`, { authenticated: true });
      const food = dataset?.foods?.find?.(item => item.id === datasetFoodId);
      if (!food) {
        throw new ToolError('Dataset food not found. Use search_nutrition_dataset to get a valid food id.');
      }
      base = { ...nutritionProfile(food.nutrition), gramsPerPiece: base.gramsPerPiece, gramsPerMl: base.gramsPerMl };
    } else if (macroFields.some(field => field in nutrition) && !sourceFields.some(field => field in nutrition)) {
      // Manually entered values no longer come from the previous source.
      base = { ...base, source: null, sourceUrl: null, sourceFoodId: null };
    }

    const parsed = completeNutritionSchema.safeParse({ ...base, ...nutrition });
    if (!parsed.success) {
      throw new ToolError(`Invalid nutrition: ${parsed.error.issues.map(issue => `${issue.path.join('.') || 'nutrition'}: ${issue.message}`).join('; ')}`);
    }
    await api.request(`api/ingredients/${ingredientId}/nutrition`, {
      method: 'PUT',
      body: parsed.data,
      authenticated: true,
      subject: 'ingredient'
    });
    return { ingredient: await findIngredient(), previousNutrition: previous };
  }));

  server.registerTool('list_terms', {
    description: 'List valid taxonomy slugs for recipe meal types, courses, cooking methods, cuisines, and tags.',
    inputSchema: z.object({
      kind: z.enum(['mealType', 'course', 'cookingMethod', 'cuisine', 'tag']).optional()
    }).strict(),
    annotations: readOnly
  }, tool(async ({ kind }) => {
    const terms = await api.request('api/terms');
    if (!Array.isArray(terms)) {
      throw new ToolError('Meal Book returned an invalid term catalog.');
    }
    return { terms: kind ? terms.filter(term => term.kind === kind) : terms };
  }));

  server.registerTool('update_recipe', {
    description: 'Apply requested changes to an existing recipe. Call get_recipe first and supply its revision. Supplied arrays replace the entire array. Publication status is preserved; edits to published recipes go live immediately. This tool cannot publish or delete recipes.',
    inputSchema: z.object({
      recipeId: recipeIdSchema,
      expectedRevision: revisionSchema,
      changes: changesSchema.describe('Only fields to change. Ingredient entries require catalog ingredientId, quantity, unit, and section.')
    }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }
  }, tool(async ({ recipeId, expectedRevision, changes }) => {
    const key = recipeId.toLowerCase();
    const previous = updates.get(key) ?? Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      const current = await api.request(`api/recipes/${recipeId}`, { authenticated: true });
      if (revision(recipeId, current) !== expectedRevision) {
        throw new ToolError('Recipe changed since it was read. Call get_recipe again and review the current version before editing.');
      }
      const proposed = { ...writableRecipe(current), ...changes, isPublished: current.isPublished };
      const parsed = writeSchema.safeParse(proposed);
      if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map(issue => issue.path.join('.') || 'recipe'))];
        throw new ToolError(`Cannot safely update the recipe because these fields are missing or invalid: ${fields.join(', ')}. Correct them explicitly or edit in the admin UI.`);
      }
      const updated = await api.request(`api/recipes/${recipeId}`, {
        method: 'PUT',
        body: parsed.data,
        authenticated: true
      });
      return { recipe: updated, revision: revision(recipeId, updated) };
    });
    updates.set(key, operation);
    try {
      return await operation;
    } finally {
      if (updates.get(key) === operation) {
        updates.delete(key);
      }
    }
  }));

  return server;
}

try {
  const api = new MealBookApi(baseUrl(process.env.MEALBOOK_BASE_URL || defaultBaseUrl));
  serveStdio(() => createServer(api), {
    onerror: () => console.error('Meal Book MCP transport error.')
  });
} catch (error) {
  console.error(error instanceof ToolError ? error.message : 'Could not start Meal Book MCP.');
  process.exitCode = 1;
}
