import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const serverPath = fileURLToPath(new URL('../server.mjs', import.meta.url));
const draftId = '11111111-1111-4111-8111-111111111111';
const publishedId = '22222222-2222-4222-8222-222222222222';
const ingredientId = '33333333-3333-4333-8333-333333333333';
const accessToken = 'test-access-token';

function recipe(id, isPublished, language) {
  return {
    id,
    name: isPublished ? 'Published rice' : 'Draft rice',
    description: 'Original description',
    servings: 2,
    prepTimeMinutes: 10,
    cookTimeMinutes: 20,
    mealTypes: ['dinner'],
    courses: ['main'],
    cookingMethods: ['steaming'],
    cuisines: [],
    caloriesPerServing: 595,
    proteinGramsPerServing: 38,
    carbohydratesGramsPerServing: 83,
    fatGramsPerServing: 10,
    addedAt: '2026-01-01T00:00:00Z',
    isPublished,
    sourceUrl: 'https://example.test/recipe',
    cookCount: 2,
    recentCookCount: 1,
    averageRating: 4,
    tags: ['easy'],
    ingredients: [{
      ingredientId,
      name: 'Chicken',
      quantity: 300,
      unit: 'g',
      section: 'Main',
      notes: 'Skinless'
    }],
    steps: ['Rør i 10 minutter.'],
    equipment: ['Rice cooker'],
    language,
    displayLanguage: language,
    isTranslated: false,
    imageUrl: `recipes/${id}/image?v=1`,
    ingredientCount: 1,
    stepCount: 1,
    ratingCount: 1
  };
}

function respond(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(value));
}

async function fixture(t, options = {}) {
  const state = {
    recipes: new Map([
      [draftId, recipe(draftId, false, 'da')],
      [publishedId, recipe(publishedId, true, 'en')]
    ]),
    calls: [],
    puts: [],
    ingredient: {
      id: ingredientId,
      nameEn: 'Chicken',
      nameDa: 'Kylling',
      nutrition: {
        basisUnit: 'g', caloriesPer100: 1, proteinPer100: 1, carbohydratesPer100: 1, fatPer100: 1,
        gramsPerPiece: 120, gramsPerMl: null, source: 'Old source', sourceUrl: null, sourceFoodId: 'old'
      }
    },
    nutritionPuts: []
  };
  const http = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    let raw = '';
    for await (const chunk of request) {
      raw += chunk;
    }
    const body = raw ? JSON.parse(raw) : undefined;
    state.calls.push({
      method: request.method,
      path: url.pathname,
      query: url.search,
      authorization: request.headers.authorization,
      userAgent: request.headers['user-agent']
    });

    if (url.pathname === '/meal-book/api/identity/login' && request.method === 'POST') {
      if (options.redirectLogin) {
        response.writeHead(307, { Location: '/meal-book/api/redirect-target' });
        response.end();
      } else if (body.email !== 'admin@example.test' || body.password !== 'test-password') {
        respond(response, 401, {});
      } else {
        respond(response, 200, { accessToken, expiresIn: 3600 });
      }
      return;
    }
    if (url.pathname === '/meal-book/api/auth/me') {
      if (request.headers.authorization !== `Bearer ${accessToken}`) {
        respond(response, 401, {});
      } else {
        respond(response, 200, { isAdmin: options.admin !== false });
      }
      return;
    }
    if (url.pathname === '/meal-book/api/terms') {
      respond(response, 200, [
        { kind: 'tag', slug: 'easy', nameEn: 'Easy', nameDa: 'Nem' },
        { kind: 'course', slug: 'main', nameEn: 'Main', nameDa: 'Hovedret' }
      ]);
      return;
    }
    if (url.pathname === '/meal-book/api/ingredients') {
      respond(response, 200, [state.ingredient]);
      return;
    }
    if (url.pathname === `/meal-book/api/ingredients/${ingredientId}/nutrition` && request.method === 'PUT') {
      if (request.headers.authorization !== `Bearer ${accessToken}`) {
        respond(response, 401, {});
        return;
      }
      state.nutritionPuts.push(body);
      state.ingredient = { ...state.ingredient, nutrition: body };
      response.writeHead(204);
      response.end();
      return;
    }
    if (url.pathname === '/meal-book/api/nutrition/dataset') {
      if (request.headers.authorization !== `Bearer ${accessToken}`) {
        respond(response, 401, {});
        return;
      }
      const query = url.searchParams.get('query');
      const foods = [{
        id: '42', nameEn: 'Chicken thigh, raw', nameDa: 'Kylling, lår, rå',
        nutrition: {
          basisUnit: 'g', caloriesPer100: 160, proteinPer100: 19, carbohydratesPer100: 0, fatPer100: 9,
          source: 'DTU FCDB 6.1', sourceUrl: 'https://fcdb.fooddata.dk/food/11/42', sourceFoodId: '42'
        }
      }].filter(food => food.id === query || food.nameEn.toLowerCase().includes(query.toLowerCase()));
      respond(response, 200, { name: 'DTU FCDB 6.1', citation: 'DTU', totalCount: 1, foods });
      return;
    }
    if (url.pathname === '/meal-book/api/recipes' && request.method === 'GET') {
      const search = (url.searchParams.get('search') ?? '').toLowerCase();
      const published = [...state.recipes.values()].filter(item =>
        item.isPublished && [item.name, item.description, ...item.ingredients.map(line => line.name)]
          .some(value => value?.toLowerCase().includes(search)));
      respond(response, 200, published);
      return;
    }
    if (url.pathname === '/meal-book/api/recipes/admin/drafts') {
      if (request.headers.authorization !== `Bearer ${accessToken}`) {
        respond(response, 401, {});
      } else {
        respond(response, 200, [...state.recipes.values()].filter(item => !item.isPublished));
      }
      return;
    }
    const match = url.pathname.match(/^\/meal-book\/api\/recipes\/([0-9a-f-]+)$/);
    if (match) {
      const existing = state.recipes.get(match[1]);
      if (request.headers.authorization !== `Bearer ${accessToken}`) {
        respond(response, 401, {});
      } else if (!existing) {
        respond(response, 404, {});
      } else if (request.method === 'GET') {
        respond(response, 200, existing);
      } else if (request.method === 'PUT') {
        state.puts.push(body);
        if (options.dropUpdate) {
          request.socket.destroy();
        } else if (options.rejectUpdate) {
          respond(response, options.rejectUpdate, { errors: { ingredients: ['Unknown ingredient.'] } });
        } else {
          const updated = {
            ...existing,
            ...body,
            ingredients: body.ingredients.map(line => ({ ...line, name: 'Chicken', notes: line.notes ?? null })),
            displayLanguage: body.language,
            isTranslated: false
          };
          state.recipes.set(match[1], updated);
          respond(response, 200, updated);
        }
      } else {
        respond(response, 405, {});
      }
      return;
    }
    respond(response, 404, {});
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const env = {
    ...getDefaultEnvironment(),
    LOCALAPPDATA: options.localAppData ?? join(tmpdir(), `meal-book-no-credentials-${randomUUID()}`),
    MEALBOOK_BASE_URL: `http://127.0.0.1:${http.address().port}/meal-book/`
  };
  if (options.credentials !== false) {
    env.MEALBOOK_ADMIN_EMAIL = options.email ?? 'admin@example.test';
    env.MEALBOOK_ADMIN_PASSWORD = options.password ?? 'test-password';
  }
  const client = new Client(
    { name: 'meal-book-test', version: '1.0.0' },
    options.modern ? { versionNegotiation: { mode: 'auto' } } : undefined
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env,
    stderr: 'pipe'
  });
  t.after(async () => {
    await client.close();
    await new Promise((resolve, reject) => http.close(error => error ? reject(error) : resolve()));
  });
  await client.connect(transport);
  return { client, state };
}

async function call(client, name, args) {
  const response = await client.callTool({ name, arguments: args });
  assert.notEqual(response.isError, true, response.content?.[0]?.text);
  assert.equal(response.content[0].type, 'text');
  return JSON.parse(response.content[0].text);
}

test('exposes recipe tools to legacy and modern MCP clients', async t => {
  for (const modern of [false, true]) {
    const { client } = await fixture(t, { modern });
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(item => item.name).sort(), [
      'find_ingredients', 'get_recipe', 'list_terms', 'search_nutrition_dataset', 'search_recipes',
      'set_ingredient_nutrition', 'update_recipe'
    ]);
    assert.equal(tools.find(item => item.name === 'update_recipe').annotations.destructiveHint, true);
    assert.equal(tools.find(item => item.name === 'set_ingredient_nutrition').annotations.destructiveHint, true);
  }
});

test('sets ingredient nutrition from the dataset while keeping unit conversions', async t => {
  const { client, state } = await fixture(t);
  const found = await call(client, 'search_nutrition_dataset', { query: 'thigh' });
  assert.equal(found.foods[0].id, '42');
  const result = await call(client, 'set_ingredient_nutrition', {
    ingredientId, datasetFoodId: '42', nutrition: { gramsPerMl: 1.05 }
  });
  assert.deepEqual(state.nutritionPuts[0], {
    basisUnit: 'g', caloriesPer100: 160, proteinPer100: 19, carbohydratesPer100: 0, fatPer100: 9,
    gramsPerPiece: 120, gramsPerMl: 1.05, source: 'DTU FCDB 6.1',
    sourceUrl: 'https://fcdb.fooddata.dk/food/11/42', sourceFoodId: '42'
  });
  assert.equal(result.previousNutrition.sourceFoodId, 'old');
  assert.equal(result.ingredient.nutrition.caloriesPer100, 160);
});

test('manual ingredient values clear the previous source and are validated', async t => {
  const { client, state } = await fixture(t);
  await call(client, 'set_ingredient_nutrition', { ingredientId, nutrition: { caloriesPer100: 200 } });
  assert.equal(state.nutritionPuts[0].caloriesPer100, 200);
  assert.equal(state.nutritionPuts[0].proteinPer100, 1);
  assert.equal(state.nutritionPuts[0].gramsPerPiece, 120);
  assert.equal(state.nutritionPuts[0].source, null);
  assert.equal(state.nutritionPuts[0].sourceFoodId, null);

  await call(client, 'set_ingredient_nutrition', { ingredientId, nutrition: { gramsPerPiece: 90 } });
  assert.equal(state.nutritionPuts[1].caloriesPer100, 200);

  for (const args of [
    { ingredientId, nutrition: { fatPer100: 150 } },
    { ingredientId, datasetFoodId: 'missing' },
    { ingredientId },
    { ingredientId: draftId, nutrition: { gramsPerPiece: 1 } }
  ]) {
    const response = await client.callTool({ name: 'set_ingredient_nutrition', arguments: args });
    assert.equal(response.isError, true);
  }
  assert.equal(state.nutritionPuts.length, 2);
});

test('searches published recipes, drafts, ingredients, and taxonomy', async t => {
  const { client, state } = await fixture(t);
  const found = await call(client, 'search_recipes', { query: 'rice' });
  assert.equal(found.total, 2);
  assert.deepEqual(found.recipes.map(item => item.isPublished), [false, true]);
  assert.equal((await call(client, 'search_recipes', { status: 'published' })).total, 1);
  assert.equal((await call(client, 'search_recipes', { status: 'drafts', query: 'chicken' })).total, 1);
  assert.equal((await call(client, 'find_ingredients', { query: 'kylling' })).ingredients[0].id, ingredientId);
  assert.deepEqual((await call(client, 'list_terms', { kind: 'tag' })).terms.map(item => item.slug), ['easy']);
  assert.equal(state.calls.filter(item => item.path.endsWith('/identity/login')).length, 1);
  assert.equal(state.calls.find(item => item.path.endsWith('/identity/login')).query, '?useCookies=false');
  assert.ok(state.calls.every(item => item.userAgent === 'MealBook-MCP/1.0'));
});

test('updates a draft without publishing or losing unrelated fields', async t => {
  const { client, state } = await fixture(t);
  const before = structuredClone(state.recipes.get(draftId));
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  assert.equal(read.recipe.language, 'da');
  assert.equal(read.recipe.steps[0], 'Rør i 10 minutter.');
  const updated = await call(client, 'update_recipe', {
    recipeId: draftId,
    expectedRevision: read.revision,
    changes: { description: 'Updated description', servings: 4 }
  });
  const body = state.puts[0];
  assert.equal(body.isPublished, false);
  assert.equal(body.description, 'Updated description');
  assert.equal(body.servings, 4);
  assert.equal(body.sourceUrl, before.sourceUrl);
  assert.equal(body.language, before.language);
  assert.deepEqual(body.ingredients, before.ingredients.map(({ name, ...line }) => line));
  assert.deepEqual(body.steps, before.steps);
  assert.deepEqual(body.equipment, before.equipment);
  assert.deepEqual(body.tags, before.tags);
  assert.equal(body.caloriesPerServing, before.caloriesPerServing);
  assert.equal(body.imageUrl, undefined);
  assert.equal(updated.recipe.imageUrl, before.imageUrl);
  assert.equal(updated.recipe.isPublished, false);
  assert.notEqual(updated.revision, read.revision);
  assert.ok(state.calls.filter(item => item.path.endsWith(draftId)).every(item => item.query === ''));
});

test('updates published recipes while preserving their published status', async t => {
  const { client, state } = await fixture(t);
  const read = await call(client, 'get_recipe', { recipeId: publishedId });
  const updated = await call(client, 'update_recipe', {
    recipeId: publishedId,
    expectedRevision: read.revision,
    changes: { tags: [], caloriesPerServing: null }
  });
  assert.equal(state.puts[0].isPublished, true);
  assert.deepEqual(state.puts[0].tags, []);
  assert.equal(state.puts[0].caloriesPerServing, null);
  assert.equal(updated.recipe.isPublished, true);
});

test('preserves manual nutrition and excluded ingredients during unrelated edits', async t => {
  const { client, state } = await fixture(t);
  const current = state.recipes.get(draftId);
  current.manualNutrition = { calories: null, protein: 25, carbohydrates: 40, fat: 5 };
  current.ingredients[0].excludeFromNutrition = true;
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  await call(client, 'update_recipe', {
    recipeId: draftId,
    expectedRevision: read.revision,
    changes: { description: 'Unrelated edit' }
  });
  assert.equal(state.puts[0].caloriesPerServing, null);
  assert.equal(state.puts[0].proteinGramsPerServing, 25);
  assert.equal(state.puts[0].carbohydratesGramsPerServing, 40);
  assert.equal(state.puts[0].fatGramsPerServing, 5);
  assert.equal(state.puts[0].ingredients[0].excludeFromNutrition, true);
});

test('rejects stale revisions and serializes simultaneous edits', async t => {
  const { client, state } = await fixture(t);
  const old = await call(client, 'get_recipe', { recipeId: draftId });
  state.recipes.get(draftId).description = 'Changed elsewhere';
  const stale = await client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: old.revision, changes: { servings: 3 } }
  });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /changed since it was read/i);
  assert.equal(state.puts.length, 0);

  const current = await call(client, 'get_recipe', { recipeId: draftId });
  const results = await Promise.all([3, 4].map(servings => client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: current.revision, changes: { servings } }
  })));
  assert.equal(results.filter(item => item.isError === true).length, 1);
  assert.equal(state.puts.length, 1);
});

test('cannot publish through update_recipe or edit translated content', async t => {
  const { client, state } = await fixture(t);
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  const attempt = await client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: read.revision, changes: { isPublished: true } }
  });
  assert.equal(attempt.isError, true);
  assert.equal(state.puts.length, 0);
  state.recipes.get(draftId).isTranslated = true;
  const translated = await client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(translated.isError, true);
  assert.match(translated.content[0].text, /original recipe language/i);
});

test('refuses invalid legacy fields unless explicitly corrected', async t => {
  const { client, state } = await fixture(t);
  state.recipes.get(draftId).ingredients[0].ingredientId = null;
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  const failed = await client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: read.revision, changes: { servings: 3 } }
  });
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /ingredients\.0\.ingredientId/);
  assert.equal(state.puts.length, 0);
  await call(client, 'update_recipe', {
    recipeId: draftId,
    expectedRevision: read.revision,
    changes: { ingredients: [{ ingredientId, quantity: 300, unit: 'g', section: 'Main' }] }
  });
  assert.equal(state.puts.length, 1);
});

test('requires admin credentials without exposing secrets', async t => {
  const missing = await fixture(t, { credentials: false });
  assert.equal((await call(missing.client, 'list_terms', {})).terms.length, 2);
  const noCredentials = await missing.client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(noCredentials.isError, true);
  assert.match(noCredentials.content[0].text, /credentials are not configured/i);
  assert.equal(missing.state.calls.filter(item => item.path.endsWith('/identity/login')).length, 0);

  const nonAdmin = await fixture(t, { admin: false });
  const forbidden = await nonAdmin.client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(forbidden.isError, true);
  assert.match(forbidden.content[0].text, /not an administrator/i);
  assert.doesNotMatch(forbidden.content[0].text, /test-password|test-access-token/);
  assert.equal(nonAdmin.state.puts.length, 0);

  const invalidEmail = await fixture(t, { email: 'not-an-email' });
  const invalid = await invalidEmail.client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(invalid.isError, true);
  assert.match(invalid.content[0].text, /username must be the email address/i);
  assert.equal(invalidEmail.state.calls.length, 0);

  const incorrectPassword = await fixture(t, { password: 'wrong-test-password' });
  const rejected = await incorrectPassword.client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /sign-in failed \(HTTP 401\)/i);
  assert.doesNotMatch(rejected.content[0].text, /wrong-test-password/);
});

test('loads credentials encrypted for the Windows account', { skip: process.platform !== 'win32' }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'meal-book-mcp-test-'));
  const credentialDirectory = join(directory, 'MealBook');
  const credentialFile = join(credentialDirectory, 'mcp-credentials.xml');
  try {
    const script = `
function Get-Credential {
  param($Message)
  $password = ConvertTo-SecureString 'test-password' -AsPlainText -Force
  [System.Management.Automation.PSCredential]::new('admin@example.test', $password)
}
& $env:MEALBOOK_CREDENTIAL_SCRIPT
`;
    const setup = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: {
        ...getDefaultEnvironment(),
        LOCALAPPDATA: directory,
        MEALBOOK_CREDENTIAL_SCRIPT: fileURLToPath(new URL('../configure-credentials.ps1', import.meta.url))
      },
      encoding: 'utf8',
      timeout: 10000
    });
    assert.equal(setup.status, 0, setup.stderr);
    assert.doesNotMatch(readFileSync(credentialFile, 'utf8'), /test-password/);
    const { client } = await fixture(t, { credentials: false, localAppData: directory });
    assert.equal((await call(client, 'get_recipe', { recipeId: draftId })).recipe.id, draftId);
  } finally {
    if (existsSync(credentialFile)) unlinkSync(credentialFile);
    for (const path of [
      credentialDirectory,
      join(directory, 'Microsoft', 'Windows', 'Caches'),
      join(directory, 'Microsoft', 'Windows'),
      join(directory, 'Microsoft'),
      directory
    ]) {
      if (existsSync(path)) rmdirSync(path);
    }
  }
});

test('reports validation errors without retrying writes', async t => {
  const { client, state } = await fixture(t, { rejectUpdate: 400 });
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  const response = await client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: read.revision, changes: { servings: 3 } }
  });
  assert.equal(response.isError, true);
  assert.match(response.content[0].text, /Unknown ingredient/);
  assert.equal(state.puts.length, 1);
});

test('warns about an uncertain update and never retries it', async t => {
  const { client, state } = await fixture(t, { dropUpdate: true });
  const read = await call(client, 'get_recipe', { recipeId: draftId });
  const response = await client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: read.revision, changes: { servings: 3 } }
  });
  assert.equal(response.isError, true);
  assert.match(response.content[0].text, /may have succeeded.*check the recipe before retrying/i);
  assert.equal(state.puts.length, 1);

  const unavailable = await fixture(t, { rejectUpdate: 503 });
  const current = await call(unavailable.client, 'get_recipe', { recipeId: draftId });
  const failed = await unavailable.client.callTool({
    name: 'update_recipe',
    arguments: { recipeId: draftId, expectedRevision: current.revision, changes: { servings: 3 } }
  });
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /HTTP 503.*may have succeeded/i);
  assert.equal(unavailable.state.puts.length, 1);
});

test('does not follow login redirects or allow remote HTTP origins', async t => {
  const { client, state } = await fixture(t, { redirectLogin: true });
  const response = await client.callTool({ name: 'get_recipe', arguments: { recipeId: draftId } });
  assert.equal(response.isError, true);
  assert.equal(state.calls.filter(item => item.path.endsWith('/redirect-target')).length, 0);

  const child = spawnSync(process.execPath, [serverPath], {
    env: { ...getDefaultEnvironment(), MEALBOOK_BASE_URL: 'http://example.test/' },
    encoding: 'utf8',
    timeout: 10000
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /must use HTTPS/i);
});
