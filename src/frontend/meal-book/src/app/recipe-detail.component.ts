import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { I18nService, TranslationKey } from './i18n.service';
import { CookLog, Recipe, RecipeApiService } from './recipe-api.service';
import { RecipeImagePipe } from './recipe-image.pipe';
import { CatalogService } from './catalog.service';
import { formatAmount } from './servings-scaling';
import { PlanButtonComponent } from './plan-button.component';
import { FavoriteButtonComponent } from './favorite-button.component';
import { StarRatingComponent } from './star-rating.component';
import { CookLogEntryComponent } from './cook-log-entry.component';
import { RecipeCommentsComponent } from './recipe-comments.component';

@Component({
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, RouterLink, RecipeImagePipe, PlanButtonComponent, FavoriteButtonComponent, StarRatingComponent, CookLogEntryComponent, RecipeCommentsComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (recipe(); as item) {
      <a class="back-link" routerLink="/recipes">{{ i18n.t('common.backToRecipes') }}</a>
      <section class="recipe-detail-heading">
        @if (item.imageUrl | recipeImage; as src) { <img class="hero-image" [src]="src" [alt]="item.name" /> }
        <p class="eyebrow">{{ catalog.label('cuisine', item.cuisines[0] ?? '') || i18n.t('common.recipeFallback') }} · {{ catalog.label('mealType', item.mealTypes[0] ?? '') || i18n.t('common.anyMeal') }} · {{ catalog.label('course', item.courses[0] ?? '') || i18n.t('common.anyCourse') }}</p>
        <h1>{{ item.name }}</h1>
        @if (item.isTranslated) {
          <p class="translation-badge">{{ i18n.t('detail.translated', { language: i18n.languageName(item.language) }) }}</p>
        }
        <p class="intro">{{ item.description }}</p>
        <div class="detail-facts">
          <span>{{ i18n.t('detail.minTotal', { n: item.prepTimeMinutes + item.cookTimeMinutes }) }}</span>
          <span>{{ i18n.t('detail.minPrep', { n: item.prepTimeMinutes }) }}</span>
          <span>{{ i18n.t('detail.minCook', { n: item.cookTimeMinutes }) }}</span>
          <span>{{ i18n.t('common.servings', { n: item.servings }) }}</span>
          @if (item.cookCount) { <span>{{ i18n.t('common.cooks', { n: item.cookCount }) }}</span> }
          @if (item.averageRating) { <span>★ {{ item.averageRating | number:'1.1-1' }} {{ i18n.t('list.ratingCount', { n: item.ratingCount }) }}</span> }
        </div>
        <div class="tag-list">
          @for (slug of item.mealTypes; track slug) { <span class="tag">{{ catalog.label('mealType', slug) }}</span> }
          @for (slug of item.courses; track slug) { <span class="tag">{{ catalog.label('course', slug) }}</span> }
          @for (slug of item.cookingMethods; track slug) { <span class="tag">{{ catalog.label('cookingMethod', slug) }}</span> }
          @for (slug of item.cuisines; track slug) { <span class="tag">{{ catalog.label('cuisine', slug) }}</span> }
          @for (tag of item.tags; track tag) { <span class="tag">{{ catalog.label('tag', tag) }}</span> }
        </div>
        <div class="admin-actions">
          @if (item.steps.length) {
            <a class="button" [routerLink]="['/recipes', item.id, 'cook']" [queryParams]="{ servings: servings() }">👨‍🍳 {{ i18n.t('cook.start') }}</a>
          }
          <app-favorite-button [recipeId]="item.id" />
          <app-plan-button [recipeId]="item.id" />
          @if (auth.currentUser()) {
            <a class="button secondary" routerLink="/nutrition" [queryParams]="{ recipeId: item.id }">{{ i18n.t('nutrition.logRecipe') }}</a>
          }
        </div>
      </section>

      <div class="detail-columns">
        <aside>
          <section class="detail-card">
            <p class="eyebrow">{{ i18n.t('detail.needs') }}</p>
            <h2>{{ i18n.t('detail.ingredients') }}</h2>
            <div class="servings-scaler">
              <span class="servings-label">{{ i18n.t('detail.servings') }}</span>
              <button type="button" class="button secondary" [attr.aria-label]="i18n.t('detail.servings.decrease')" [disabled]="servings() <= 1" (click)="changeServings(-1)">−</button>
              <input type="number" min="1" max="100" step="1" [value]="servings()" [attr.aria-label]="i18n.t('detail.servings')" (change)="setServings($any($event.target))" />
              <button type="button" class="button secondary" [attr.aria-label]="i18n.t('detail.servings.increase')" [disabled]="servings() >= 100" (click)="changeServings(1)">+</button>
              @if (servings() !== item.servings) {
                <button type="button" class="link-button" (click)="servings.set(item.servings)">{{ i18n.t('detail.servings.reset', { n: item.servings }) }}</button>
              }
            </div>
            @for (group of ingredientGroups(item.ingredients); track group.key) {
              @if (group.section) { <h3 class="ingredient-section-title">{{ group.section }}</h3> }
              <ul class="ingredient-list">
                @for (ingredient of group.ingredients; track $index) {
                  <li><strong>{{ amount(ingredient, item.servings) }}</strong> {{ ingredient.name }}
                    @if (ingredient.notes) { <span class="muted">— {{ ingredient.notes }}</span> }
                    @if (ingredient.excludeFromNutrition) { <span class="muted"> ({{ i18n.t('nutrition.excluded') }})</span> }
                  </li>
                }
              </ul>
            }
            @if (item.equipment.length) {
              <h3>{{ i18n.t('detail.equipment') }}</h3>
              <ul class="plain-list">@for (tool of item.equipment; track tool) { <li>{{ tool }}</li> }</ul>
            }
            @if (item.caloriesPerServing != null || item.proteinGramsPerServing != null || item.carbohydratesGramsPerServing != null || item.fatGramsPerServing != null) {
              <h3>{{ i18n.t('detail.nutrition') }}</h3>
              <p class="muted">
                @if (item.caloriesPerServing != null) { {{ i18n.t('detail.kcal', { n: item.caloriesPerServing }) }} }
                @if (item.proteinGramsPerServing != null) { · {{ i18n.t('detail.protein', { n: item.proteinGramsPerServing }) }} }
                @if (item.carbohydratesGramsPerServing != null) { · {{ i18n.t('detail.carbs', { n: item.carbohydratesGramsPerServing }) }} }
                @if (item.fatGramsPerServing != null) { · {{ i18n.t('detail.fat', { n: item.fatGramsPerServing }) }} }
              </p>
            }
            @if (item.nutritionCalculation; as calculation) {
              <p class="field-hint">{{ i18n.t(calculation.isComplete ? 'nutrition.calculated' : 'nutrition.manualFallback') }}</p>
              @if (calculation.missingIngredients.length) {
                <p class="field-hint">{{ i18n.t('nutrition.missingData') }}: {{ calculation.missingIngredients.join(', ') }}</p>
              }
            }
          </section>
        </aside>
        <section class="detail-card instructions">
          <p class="eyebrow">{{ i18n.t('detail.cooking') }}</p>
          <h2>{{ i18n.t('detail.method') }}</h2>
          <ol class="steps-list">
            @for (step of item.steps; track $index) {
              <li><span class="step-number">{{ $index + 1 }}</span><p>{{ step }}</p></li>
            }
          </ol>
        </section>
      </div>

      @if (auth.currentUser()) {
        <section class="cook-panel">
          <div><p class="eyebrow">{{ i18n.t('detail.madeThis') }}</p><h2>{{ i18n.t('detail.logCook') }}</h2><p class="muted">{{ i18n.t('detail.logCookHelp') }}</p></div>
          <form (ngSubmit)="logCooked()">
            <div class="field">
              <span class="rating-label" aria-hidden="true">{{ i18n.t('detail.rating') }}</span>
              <app-star-rating [(value)]="rating" />
              <span class="field-hint">{{ i18n.t('stars.hint') }}</span>
            </div>
            <label>{{ i18n.t('detail.notes') }}
              <textarea name="notes" rows="2" [(ngModel)]="notes" maxlength="1000" [placeholder]="i18n.t('detail.notes.placeholder')"></textarea>
            </label>
            <button class="button" type="submit" [disabled]="saving()">@if (saving()) { <span class="spinner" aria-hidden="true"></span> }{{ i18n.t('detail.cooked') }}</button>
          </form>
          @if (message()) { <p class="success-message" role="status">{{ i18n.t(message()!) }}</p> }
          @if (error()) { <p class="error-message" role="alert">{{ i18n.t(error()!) }}</p> }
        </section>
        @if (myCooks().length) {
          <section class="my-cooks" aria-labelledby="my-cooks-title">
            <h2 id="my-cooks-title">{{ i18n.t('detail.myCooks') }}</h2>
            <p class="muted">{{ i18n.t('detail.myCooks.help') }}</p>
            <div class="history-list">
              @for (entry of myCooks(); track entry.id) {
                <app-cook-log-entry [entry]="entry" [showRecipe]="false" (changed)="refreshCooks()" (deleted)="refreshCooks()" />
              }
            </div>
          </section>
        }
        <app-recipe-comments [recipeId]="item.id" />
      } @else {
        <p class="muted sign-in-note"><a routerLink="/login">{{ i18n.t('detail.signInLink') }}</a>{{ i18n.t('detail.signInNote.after') }}</p>
      }
      <p class="muted added-date">{{ i18n.t('detail.added', { date: (item.addedAt | date:'longDate') ?? '' }) }}</p>
      @if (auth.currentUser()?.isAdmin) {
        @if (deleteRequested()) {
          <section class="delete-confirmation" role="alertdialog" aria-labelledby="delete-confirmation-title">
            <h2 id="delete-confirmation-title">{{ i18n.t('detail.deleteConfirmTitle') }}</h2>
            <p>{{ i18n.t('detail.deleteConfirm', { name: item.name }) }}</p>
            @if (deleteError()) { <p class="error-message" role="alert">{{ i18n.t(deleteError()!) }}</p> }
            <div class="admin-actions">
              <button class="button secondary" type="button" [disabled]="deleting()" (click)="cancelDelete()">{{ i18n.t('common.cancel') }}</button>
              <button class="button danger" type="button" [disabled]="deleting()" (click)="deleteRecipe()">
                @if (deleting()) { <span class="spinner" aria-hidden="true"></span> }
                {{ i18n.t('detail.deleteConfirmAction') }}
              </button>
            </div>
          </section>
        }
        <div class="recipe-admin-controls">
          <a class="button secondary" [routerLink]="['/admin/recipes', item.id, 'edit']">{{ i18n.t('detail.edit') }}</a>
          <button class="button danger" type="button" [disabled]="deleteRequested()" (click)="requestDelete()">{{ i18n.t('detail.delete') }}</button>
        </div>
      }
    } @else if (error()) {
      <div class="state-card" role="alert">{{ i18n.t(error()!) }}</div>
    } @else {
      <div class="state-card" role="status">{{ i18n.t('detail.loading') }}</div>
    }
  `
})
export class RecipeDetailComponent {
  private readonly api = inject(RecipeApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  readonly recipe = signal<Recipe | null>(null);
  readonly error = signal<TranslationKey | null>(null);
  readonly message = signal<TranslationKey | null>(null);
  readonly saving = signal(false);
  readonly servings = signal(1);
  readonly deleteRequested = signal(false);
  readonly deleting = signal(false);
  readonly deleteError = signal<TranslationKey | null>(null);
  readonly myCooks = signal<CookLog[]>([]);
  rating: number | null = null;
  notes = '';

  constructor() {
    effect(() => {
      this.i18n.lang();
      untracked(() => this.load());
    });
  }

  ingredientGroups(ingredients: Recipe['ingredients']): { key: string; section: string; ingredients: Recipe['ingredients'] }[] {
    const groups = new Map<string, { key: string; section: string; ingredients: Recipe['ingredients'] }>();
    for (const ingredient of ingredients) {
      const section = ingredient.section?.trim() || this.i18n.t('detail.sectionDefault');
      const key = section.toLocaleLowerCase();
      const group = groups.get(key) ?? { key, section, ingredients: [] };
      group.ingredients.push(ingredient);
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  amount(ingredient: Recipe['ingredients'][number], baseServings: number): string {
    return formatAmount(
      ingredient.quantity,
      ingredient.unit,
      this.servings() / baseServings,
      this.i18n.lang() === 'da' ? 'da' : 'en');
  }

  changeServings(delta: number): void {
    this.servings.update(value => Math.min(100, Math.max(1, value + delta)));
  }

  setServings(input: HTMLInputElement): void {
    const value = Math.round(Number(input.value));
    if (Number.isFinite(value) && value >= 1) {
      this.servings.set(Math.min(100, value));
    }

    input.value = String(this.servings());
  }

  private load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('detail.notFound');
      return;
    }
    this.api.getRecipe(id).subscribe({
      next: value => {
        if (this.recipe()?.id !== value.id) {
          this.servings.set(value.servings);
        }
        this.recipe.set(value);
        this.error.set(null);
        this.loadMyCooks(value.id);
      },
      error: () => this.error.set('detail.notFoundShort')
    });
  }

  // Re-reads the recipe too, so the cook count and average rating reflect the change.
  refreshCooks(): void {
    this.load();
  }

  private loadMyCooks(recipeId: string): void {
    if (!this.auth.token()) {
      this.myCooks.set([]);
      return;
    }
    this.api.getCookHistory(recipeId).subscribe({
      next: logs => this.myCooks.set(logs),
      error: () => this.myCooks.set([])
    });
  }

  logCooked(): void {
    const recipe = this.recipe();
    if (!recipe) return;
    this.saving.set(true);
    this.error.set(null);
    this.api.logCooked(recipe.id, this.rating, this.notes).subscribe({
      next: () => {
        this.saving.set(false);
        this.message.set('detail.cookSaved');
        this.rating = null;
        this.notes = '';
        this.refreshCooks();
      },
      error: () => {
        this.saving.set(false);
        this.error.set('detail.cookFailed');
      }
    });
  }

  requestDelete(): void {
    this.deleteError.set(null);
    this.deleteRequested.set(true);
  }

  cancelDelete(): void {
    if (this.deleting()) return;
    this.deleteRequested.set(false);
    this.deleteError.set(null);
  }

  deleteRecipe(): void {
    const recipe = this.recipe();
    if (!recipe || this.deleting() || !this.deleteRequested()) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    this.api.deleteRecipe(recipe.id).subscribe({
      next: () => void this.router.navigate(['/recipes']),
      error: () => {
        this.deleting.set(false);
        this.deleteError.set('detail.deleteFailed');
      }
    });
  }
}
