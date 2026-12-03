import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogIngredient, CatalogService } from './catalog.service';
import { I18nService } from './i18n.service';
import { DatasetFood, NutritionDataset, NutritionProfile, NutritionService } from './nutrition.service';
import { SelectFieldComponent } from './select-field.component';

interface ReviewedMatch { ingredient: CatalogIngredient; food: DatasetFood }

@Component({
  imports: [FormsModule, SelectFieldComponent],
  template: `
    <section class="page-heading">
      <p class="eyebrow">{{ i18n.t('ingredients.eyebrow') }}</p>
      <h1>{{ i18n.t('nutrition.importTitle') }}</h1>
      <p class="intro">{{ i18n.t('nutrition.importHelp') }}</p>
    </section>
    @if (error()) { <p class="error-message" role="alert">{{ i18n.t('nutrition.failed') }}</p> }
    @if (saved()) { <p class="success-message" role="status">{{ i18n.t('nutrition.imported') }}</p> }
    <section class="detail-card">
      <form class="search-form" (ngSubmit)="search()">
        <label>{{ i18n.t('nutrition.searchDataset') }}<input name="query" [(ngModel)]="query" maxlength="200" /></label>
        <button class="button" type="submit" [disabled]="loading()">{{ i18n.t('home.search') }}</button>
      </form>
      @if (data(); as dataset) {
        <p class="muted">{{ dataset.name }} · {{ dataset.totalCount }} {{ i18n.t('nutrition.datasetFoods') }}</p>
        <div class="match-grid">
          <div>
            <label>{{ i18n.t('nutrition.datasetFood') }}</label>
            <app-select-field [options]="foodOptions()" [searchable]="true" [multiple]="false"
              [(value)]="foodId" [ariaLabel]="i18n.t('nutrition.datasetFood')" />
          </div>
          <div>
            <label>{{ i18n.t('nutrition.ingredient') }}</label>
            <app-select-field [options]="catalog.ingredientOptions()" [searchable]="true" [multiple]="false"
              [(value)]="ingredientId" [ariaLabel]="i18n.t('nutrition.ingredient')" />
          </div>
        </div>
        @if (selectedFood(); as food) {
          <p>{{ food.nameEn }} / {{ food.nameDa }}</p>
          <p>{{ summary(food.nutrition) }}</p>
        }
        <button class="button secondary" type="button" (click)="stage()" [disabled]="!foodId.length || !ingredientId.length || busy()">
          {{ i18n.t('nutrition.reviewMatch') }}
        </button>
        <p class="field-hint">{{ i18n.t('nutrition.matchHelp') }}</p>
        <p class="muted attribution">{{ dataset.citation }}
          <a [href]="dataset.sourceUrl" target="_blank" rel="noopener">{{ i18n.t('nutrition.source') }}</a> ·
          <a [href]="dataset.licenseUrl" target="_blank" rel="noopener">CC BY 4.0</a>
        </p>
      }
    </section>
    @if (pending().length) {
      <section class="detail-card">
        <h2>{{ i18n.t('nutrition.reviewTitle') }}</h2>
        <p>{{ i18n.t('nutrition.replaceWarning') }}</p>
        @for (match of pending(); track match.ingredient.id) {
          <article class="review-row">
            <div>
              <strong>{{ match.ingredient.nameEn }} / {{ match.ingredient.nameDa }}</strong>
              <p>{{ i18n.t('nutrition.current') }}: {{ summary(match.ingredient.nutrition) }}</p>
              <p>{{ i18n.t('nutrition.replaceWith') }}: {{ match.food.nameEn }} / {{ match.food.nameDa }} ({{ match.food.id }})</p>
              <p>{{ summary(match.food.nutrition) }}</p>
            </div>
            <button type="button" class="button secondary small" (click)="unstage(match.ingredient.id)" [disabled]="busy()">{{ i18n.t('common.remove') }}</button>
          </article>
        }
        <button type="button" class="button" (click)="apply()" [disabled]="busy()">{{ i18n.t('nutrition.importReviewed') }}</button>
      </section>
    }
  `,
  styles: `
    .detail-card { margin-bottom: 1.5rem; } .search-form { display: flex; flex-wrap: wrap; gap: 1rem; align-items: end; margin-bottom: 1rem; }
    .match-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 1rem; margin-bottom: 1rem; }
    .review-row { display: flex; gap: 1rem; justify-content: space-between; align-items: start; border-bottom: 1px solid var(--line); padding: 1rem 0; margin-bottom: 1rem; }
    .review-row p { margin: 0.4rem 0; } .attribution { margin: 1rem 0 0; font-size: 0.85rem; }
  `
})
export class NutritionImportComponent implements OnInit {
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  private readonly api = inject(NutritionService);
  readonly data = signal<NutritionDataset | null>(null);
  readonly pending = signal<ReviewedMatch[]>([]);
  readonly error = signal(false);
  readonly saved = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  query = '';
  foodId: string[] = [];
  ingredientId: string[] = [];

  ngOnInit(): void { this.catalog.load(); this.search(); }

  search(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.foodId = [];
    this.error.set(false);
    this.api.dataset(this.query).subscribe({
      next: value => { this.data.set(value); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); }
    });
  }
  foodOptions(): { value: string; label: string }[] {
    return this.data()?.foods.map(food => ({
      value: food.id, label: this.i18n.lang() === 'da' ? food.nameDa : food.nameEn
    })) ?? [];
  }
  selectedFood(): DatasetFood | undefined { return this.data()?.foods.find(food => food.id === this.foodId[0]); }
  summary(profile: NutritionProfile | null | undefined): string {
    if (!profile) return this.i18n.t('nutrition.unknown');
    const format = (value: number | null) => value == null ? '?' : new Intl.NumberFormat(this.i18n.lang(), { maximumFractionDigits: 1 }).format(value);
    return `100 ${profile.basisUnit}: ${format(profile.caloriesPer100)} kcal · ${this.i18n.t('nutrition.protein')} ${format(profile.proteinPer100)} g · ${this.i18n.t('nutrition.carbohydrates')} ${format(profile.carbohydratesPer100)} g · ${this.i18n.t('nutrition.fat')} ${format(profile.fatPer100)} g`;
  }
  stage(): void {
    const ingredient = this.catalog.ingredients().find(item => item.id === this.ingredientId[0]);
    const food = this.selectedFood();
    if (!ingredient || !food || this.busy()) return;
    if (this.pending().length >= 100 && !this.pending().some(item => item.ingredient.id === ingredient.id)) {
      this.error.set(true);
      return;
    }
    this.pending.update(items => [...items.filter(item => item.ingredient.id !== ingredient.id), { ingredient, food }]);
    this.saved.set(false);
  }
  unstage(id: string): void { this.pending.update(items => items.filter(item => item.ingredient.id !== id)); }
  apply(): void {
    if (this.busy() || !this.pending().length) return;
    this.busy.set(true);
    this.error.set(false);
    this.api.importDataset(this.pending().map(match => ({ ingredientId: match.ingredient.id, foodId: match.food.id }))).subscribe({
      next: () => { this.pending.set([]); this.busy.set(false); this.saved.set(true); this.catalog.refreshIngredients(); },
      error: () => { this.busy.set(false); this.error.set(true); }
    });
  }
}
