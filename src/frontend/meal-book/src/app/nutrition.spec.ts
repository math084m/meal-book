import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CatalogService } from './catalog.service';
import { I18nService } from './i18n.service';
import { NutritionImportComponent } from './nutrition-import.component';
import { emptyNutritionProfile } from './nutrition.service';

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
