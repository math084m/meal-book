import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { CatalogService, SelectOption } from './catalog.service';
import { I18nService, TranslationKey } from './i18n.service';
import { Recipe, RecipeApiService } from './recipe-api.service';
import { SelectFieldComponent } from './select-field.component';
import { NutritionFieldsComponent, NutritionProfileComponent, nutritionFields } from './nutrition-fields.component';
import {
  DiaryEntry, DiaryEntryWrite, FoodDiary, Meal, NutritionAmounts, NutritionService, PersonalFood,
  emptyNutrition, emptyNutritionProfile, localNutritionDate
} from './nutrition.service';

@Component({
  imports: [FormsModule, SelectFieldComponent, NutritionFieldsComponent, NutritionProfileComponent],
  templateUrl: './nutrition-tracker.component.html',
  styleUrl: './nutrition-tracker.component.scss'
})
export class NutritionTrackerComponent implements OnInit {
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  private readonly api = inject(NutritionService);
  private readonly recipesApi = inject(RecipeApiService);
  private readonly route = inject(ActivatedRoute);
  readonly diary = signal<FoodDiary | null>(null);
  readonly recipes = signal<Recipe[]>([]);
  readonly foods = signal<PersonalFood[]>([]);
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly saved = signal(false);
  readonly fields = nutritionFields;
  readonly meals: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];
  date = localNutritionDate();
  source = 'recipe';
  selection: string[] = [];
  quantity = 1;
  unit = 'serving';
  meal: Meal = 'dinner';
  manualName = '';
  manualNutrition = emptyNutrition();
  goals = emptyNutrition();
  foodId: string | null = null;
  foodName = '';
  foodBrand = '';
  foodNutrition = emptyNutritionProfile();
  editingId: string | null = null;
  editDate = this.date;
  editMeal: Meal = 'dinner';
  editQuantity = 1;
  private diaryRequest = 0;

  ngOnInit(): void {
    this.catalog.load();
    const recipeId = this.route.snapshot.queryParamMap.get('recipeId');
    if (recipeId) this.selection = [recipeId];
    this.loadDiary();
    this.loadFoods();
    this.recipesApi.getRecipes({ sort: 'name' }).subscribe({
      next: values => this.recipes.set(values), error: () => this.error.set(true)
    });
  }

  loadDiary(): void {
    const request = ++this.diaryRequest;
    this.diary.set(null);
    this.loading.set(true);
    this.error.set(false);
    this.api.diary(this.date).subscribe({
      next: value => {
        if (request !== this.diaryRequest) return;
        this.diary.set(value);
        this.goals = { ...value.goals };
        this.loading.set(false);
      },
      error: () => {
        if (request !== this.diaryRequest) return;
        this.loading.set(false);
        this.error.set(true);
      }
    });
  }

  loadFoods(): void {
    this.api.foods().subscribe({ next: values => this.foods.set(values), error: () => this.error.set(true) });
  }

  choices(): SelectOption[] {
    if (this.source === 'ingredient') return this.catalog.ingredientOptions();
    if (this.source === 'food') return this.foods().map(food => ({
      value: food.id, label: food.brand ? `${food.brand}: ${food.name}` : food.name
    }));
    return this.recipes().map(recipe => ({ value: recipe.id, label: recipe.name }));
  }

  changeSource(): void {
    this.selection = [];
    this.quantity = 1;
    this.unit = this.source === 'recipe' ? 'serving' : this.source === 'manual' ? 'portion' : 'g';
  }

  select(ids: string[]): void {
    this.selection = ids;
    const profile = this.source === 'food' ? this.foods().find(food => food.id === ids[0])?.nutrition
      : this.catalog.ingredients().find(item => item.id === ids[0])?.nutrition;
    if (this.source !== 'recipe') this.unit = profile?.basisUnit ?? 'g';
  }

  addEntry(): void {
    const entry: DiaryEntryWrite = { date: this.date, meal: this.meal, quantity: this.quantity, unit: this.unit };
    if (this.source === 'manual') {
      entry.name = this.manualName.trim();
      entry.nutrition = this.manualNutrition;
    } else {
      const id = this.selection[0];
      if (!id) return;
      if (this.source === 'recipe') entry.recipeId = id;
      else if (this.source === 'ingredient') entry.ingredientId = id;
      else entry.foodId = id;
    }
    this.perform(this.api.addEntry(entry), () => {
      this.quantity = 1;
      this.manualName = '';
      this.manualNutrition = emptyNutrition();
      this.loadDiary();
    });
  }

  entries(meal: Meal): DiaryEntry[] {
    return this.diary()?.entries.filter(entry => entry.meal === meal) ?? [];
  }

  mealLabel(meal: Meal): TranslationKey { return `nutrition.${meal}`; }

  total(key: keyof NutritionAmounts): string {
    const diary = this.diary();
    if (!diary) return '?';
    const value = diary.totals[key];
    return value == null ? `${this.format(diary.knownTotals[key])} + ?` : this.format(value);
  }

  format(value: number | null | undefined): string {
    return value == null ? '?' : new Intl.NumberFormat(this.i18n.lang(), { maximumFractionDigits: 1 }).format(value);
  }

  kilojoules(): string {
    const diary = this.diary();
    if (!diary) return '?';
    const known = (diary.knownTotals.calories ?? 0) * 4.184;
    return `${this.format(known)}${diary.totals.calories == null ? ' + ?' : ''}`;
  }

  startEdit(entry: DiaryEntry): void {
    this.editingId = entry.id;
    this.editQuantity = entry.quantity;
    this.editMeal = entry.meal;
    this.editDate = entry.date;
  }

  saveEntry(entry: DiaryEntry): void {
    this.perform(this.api.updateEntry(entry.id, {
      date: this.editDate, meal: this.editMeal, quantity: this.editQuantity
    }), () => { this.editingId = null; this.loadDiary(); });
  }

  removeEntry(entry: DiaryEntry): void {
    if (!confirm(this.i18n.t('nutrition.deleteEntryConfirm'))) return;
    this.perform(this.api.deleteEntry(entry.id), () => this.loadDiary());
  }

  saveGoals(): void {
    this.perform(this.api.saveGoals(this.goals), () => this.loadDiary());
  }

  editFood(food: PersonalFood): void {
    this.foodId = food.id;
    this.foodName = food.name;
    this.foodBrand = food.brand ?? '';
    this.foodNutrition = { ...food.nutrition };
  }

  resetFood(): void {
    this.foodId = null;
    this.foodName = '';
    this.foodBrand = '';
    this.foodNutrition = emptyNutritionProfile();
  }

  saveFood(): void {
    this.perform(this.api.saveFood(this.foodId, {
      name: this.foodName.trim(), brand: this.foodBrand.trim() || null, nutrition: this.foodNutrition
    }), () => { this.resetFood(); this.loadFoods(); });
  }

  removeFood(food: PersonalFood): void {
    if (!confirm(this.i18n.t('nutrition.deleteFoodConfirm'))) return;
    this.perform(this.api.deleteFood(food.id), () => {
      if (this.foodId === food.id) this.resetFood();
      if (this.selection[0] === food.id) this.selection = [];
      this.loadFoods();
    });
  }

  private perform(request: Observable<unknown>, done: () => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(false);
    this.saved.set(false);
    request.subscribe({
      next: () => { this.busy.set(false); this.saved.set(true); done(); },
      error: () => { this.busy.set(false); this.error.set(true); }
    });
  }
}
