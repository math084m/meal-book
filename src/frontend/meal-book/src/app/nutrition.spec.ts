import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { CatalogService } from './catalog.service';
import { I18nService } from './i18n.service';
import { NutritionImportComponent } from './nutrition-import.component';
import { NutritionTrackerComponent } from './nutrition-tracker.component';
import { DiaryEntry, FoodDiary, emptyNutrition, emptyNutritionProfile, localNutritionDate } from './nutrition.service';
import { RecipeApiService } from './recipe-api.service';

const day = (date: string): FoodDiary => ({
  date, entries: [], totals: { calories: 0, protein: 0, carbohydrates: 0, fat: 0 },
  knownTotals: { calories: 0, protein: 0, carbohydrates: 0, fat: 0 }, goals: emptyNutrition()
});

describe('NutritionTrackerComponent', () => {
  let fixture: ComponentFixture<NutritionTrackerComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NutritionTrackerComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ recipeId: 'recipe-1' }) } } },
        { provide: RecipeApiService, useValue: { getRecipes: () => of([]) } },
        { provide: CatalogService, useValue: {
          load: () => undefined, ingredients: signal([]), ingredientOptions: () => []
        } }
      ]
    });
    TestBed.inject(I18nService).setLanguage('en');
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NutritionTrackerComponent);
    fixture.detectChanges();
    http.expectOne(req => req.url.endsWith('/nutrition/diary')).flush(day(fixture.componentInstance.date));
    http.expectOne(req => req.url.endsWith('/nutrition/foods')).flush([]);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('uses local calendar dates and ignores stale diary responses', () => {
    expect(localNutritionDate(new Date(2026, 0, 2, 0, 5))).toBe('2026-01-02');
    const component = fixture.componentInstance;
    component.date = '2026-06-01';
    component.loadDiary();
    const old = http.expectOne(req => req.params.get('date') === '2026-06-01');
    component.date = '2026-06-02';
    component.loadDiary();
    http.expectOne(req => req.params.get('date') === '2026-06-02').flush(day('2026-06-02'));
    old.flush(day('2026-06-01'));
    expect(component.diary()?.date).toBe('2026-06-02');
    expect(component.loading()).toBeFalse();
  });

  it('logs recipe servings and prevents duplicate writes while saving', () => {
    const component = fixture.componentInstance;
    expect(component.selection).toEqual(['recipe-1']);
    component.quantity = 1.5;
    component.addEntry();
    component.addEntry();
    const request = http.expectOne(req => req.url.endsWith('/nutrition/diary') && req.method === 'POST');
    expect(request.request.body).toEqual({
      date: component.date, meal: 'dinner', quantity: 1.5, unit: 'serving', recipeId: 'recipe-1'
    });
    request.flush({});
    http.expectOne(req => req.url.endsWith('/nutrition/diary') && req.method === 'GET').flush(day(component.date));
    expect(component.quantity).toBe(1);
    expect(component.busy()).toBeFalse();
  });

  it('renders incomplete totals without turning missing values into zero', () => {
    const value = day(fixture.componentInstance.date);
    value.totals.calories = null;
    value.knownTotals.calories = 50;
    fixture.componentInstance.diary.set(value);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('50 + ?');
    expect(fixture.componentInstance.total('protein')).toBe('0');
    expect(fixture.componentInstance.kilojoules()).toBe('209.2 + ?');
  });

  it('edits only snapshot amount, date and meal and saves nullable goals', () => {
    const component = fixture.componentInstance;
    const entry: DiaryEntry = {
      id: 'entry-1', date: component.date, meal: 'dinner', quantity: 1, unit: 'serving',
      name: 'Recipe', sourceKind: 'recipe', sourceId: 'recipe-1', nutrition: emptyNutrition()
    };
    component.startEdit(entry);
    component.editQuantity = 2;
    component.editDate = '2026-06-03';
    component.editMeal = 'lunch';
    component.saveEntry(entry);
    const request = http.expectOne(req => req.url.endsWith('/nutrition/diary/entry-1'));
    expect(request.request.body).toEqual({ date: '2026-06-03', meal: 'lunch', quantity: 2 });
    request.flush({});
    http.expectOne(req => req.url.endsWith('/nutrition/diary')).flush(day(component.date));
    component.goals = { calories: 2000, protein: null, carbohydrates: null, fat: 0 };
    component.saveGoals();
    const goals = http.expectOne(req => req.url.endsWith('/nutrition/goals'));
    expect(goals.request.body.fat).toBe(0);
    expect(goals.request.body.protein).toBeNull();
    goals.flush(null);
    http.expectOne(req => req.url.endsWith('/nutrition/diary')).flush(day(component.date));
  });

  it('saves personal brand profiles without altering diary snapshots', () => {
    const component = fixture.componentInstance;
    const food = { id: 'food-1', name: 'Yoghurt', brand: 'Local', nutrition: emptyNutritionProfile() };
    component.editFood(food);
    component.foodNutrition = { ...component.foodNutrition, caloriesPer100: 80, carbohydratesPer100: 4 };
    component.saveFood();
    const request = http.expectOne(req => req.url.endsWith('/nutrition/foods/food-1') && req.method === 'PUT');
    expect(request.request.body.nutrition.carbohydratesPer100).toBe(4);
    expect(request.request.body.brand).toBe('Local');
    expect(food.nutrition.caloriesPer100).toBeNull();
    request.flush({ ...food, nutrition: component.foodNutrition });
    http.expectOne(req => req.url.endsWith('/nutrition/foods')).flush([food]);
    expect(component.foodId).toBeNull();
  });
});

describe('NutritionImportComponent', () => {
  let fixture: ComponentFixture<NutritionImportComponent>;
  let http: HttpTestingController;
  let refresh: jasmine.Spy;
  const ingredient = { id: 'ingredient-1', nameEn: 'Apple', nameDa: 'Aeble', shopSectionSlug: 'produce', nutrition: null };
  const food = { id: 'dtu-1', nameEn: 'Apple, raw', nameDa: 'Aeble, raat', nutrition: {
    ...emptyNutritionProfile(), caloriesPer100: 50, carbohydratesPer100: 10
  } };

  beforeEach(() => {
    refresh = jasmine.createSpy('refreshIngredients');
    TestBed.configureTestingModule({
      imports: [NutritionImportComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: CatalogService, useValue: {
          load: () => undefined, ingredients: signal([ingredient]), refreshIngredients: refresh,
          ingredientOptions: () => [{ value: ingredient.id, label: ingredient.nameEn }]
        } }
      ]
    });
    TestBed.inject(I18nService).setLanguage('en');
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NutritionImportComponent);
    fixture.detectChanges();
    http.expectOne(req => req.url.endsWith('/nutrition/dataset')).flush({
      name: 'DTU', citation: 'DTU attribution', sourceUrl: 'https://example.test', licenseUrl: 'https://example.test',
      totalCount: 1390, foods: [food, { ...food, id: 'dtu-2', nameEn: 'Another apple' }]
    });
  });

  afterEach(() => http.verify());

  it('requires explicit matches and review before importing selected ingredients', () => {
    const component = fixture.componentInstance;
    component.foodId = [food.id];
    component.stage();
    expect(component.pending()).toEqual([]);
    component.ingredientId = [ingredient.id];
    component.stage();
    component.foodId = ['dtu-2'];
    component.stage();
    expect(component.pending().length).toBe(1);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Another apple');
    http.expectNone(req => req.method === 'POST');
    component.apply();
    const request = http.expectOne(req => req.url.endsWith('/nutrition/dataset/import'));
    expect(request.request.body).toEqual({ matches: [{ ingredientId: ingredient.id, foodId: 'dtu-2' }] });
    request.flush(null);
    expect(component.pending()).toEqual([]);
    expect(component.saved()).toBeTrue();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('retains reviewed matches when import fails so user can correct and retry', () => {
    const component = fixture.componentInstance;
    component.foodId = [food.id];
    component.ingredientId = [ingredient.id];
    component.stage();
    component.apply();
    http.expectOne(req => req.method === 'POST').flush({}, { status: 400, statusText: 'Bad Request' });
    expect(component.pending().length).toBe(1);
    expect(component.error()).toBeTrue();
    expect(refresh).not.toHaveBeenCalled();
  });
});
