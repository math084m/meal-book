import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { apiUrl } from './recipe-api.service';

export interface NutritionAmounts {
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
}

export interface NutritionProfile {
  basisUnit: 'g' | 'ml';
  caloriesPer100: number | null;
  proteinPer100: number | null;
  carbohydratesPer100: number | null;
  fatPer100: number | null;
  gramsPerPiece: number | null;
  gramsPerMl: number | null;
  source: string | null;
  sourceUrl: string | null;
  sourceFoodId?: string | null;
}

export interface PersonalFood {
  id: string;
  name: string;
  brand: string | null;
  nutrition: NutritionProfile;
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export interface DiaryAmount {
  date: string;
  meal: Meal;
  quantity: number;
}
export interface DiaryEntry extends DiaryAmount {
  id: string;
  name: string;
  sourceKind: string;
  sourceId: string | null;
  unit: string;
  nutrition: NutritionAmounts;
}
export interface DiaryEntryWrite extends DiaryAmount {
  recipeId?: string;
  ingredientId?: string;
  foodId?: string;
  name?: string;
  unit: string;
  nutrition?: NutritionAmounts;
}
export interface FoodDiary {
  date: string;
  entries: DiaryEntry[];
  totals: NutritionAmounts;
  knownTotals: NutritionAmounts;
  goals: NutritionAmounts;
}
export interface DatasetFood {
  id: string;
  nameEn: string;
  nameDa: string;
  nutrition: NutritionProfile;
}
export interface NutritionDataset {
  name: string;
  citation: string;
  sourceUrl: string;
  licenseUrl: string;
  totalCount: number;
  foods: DatasetFood[];
}

export const emptyNutrition = (): NutritionAmounts =>
  ({ calories: null, protein: null, carbohydrates: null, fat: null });
export const emptyNutritionProfile = (): NutritionProfile => ({
  basisUnit: 'g', caloriesPer100: null, proteinPer100: null, carbohydratesPer100: null,
  fatPer100: null, gramsPerPiece: null, gramsPerMl: null, source: null, sourceUrl: null
});
export function localNutritionDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

@Injectable({ providedIn: 'root' })
export class NutritionService {
  private readonly http = inject(HttpClient);

  diary(date: string): Observable<FoodDiary> {
    return this.http.get<FoodDiary>(`${apiUrl}nutrition/diary`, { params: { date } });
  }
  addEntry(entry: DiaryEntryWrite): Observable<DiaryEntry> {
    return this.http.post<DiaryEntry>(`${apiUrl}nutrition/diary`, entry);
  }
  updateEntry(id: string, entry: DiaryAmount): Observable<DiaryEntry> {
    return this.http.put<DiaryEntry>(`${apiUrl}nutrition/diary/${id}`, entry);
  }
  deleteEntry(id: string): Observable<void> {
    return this.http.delete<void>(`${apiUrl}nutrition/diary/${id}`);
  }
  saveGoals(goals: NutritionAmounts): Observable<void> {
    return this.http.put<void>(`${apiUrl}nutrition/goals`, goals);
  }
  foods(): Observable<PersonalFood[]> {
    return this.http.get<PersonalFood[]>(`${apiUrl}nutrition/foods`);
  }
  saveFood(id: string | null, food: Omit<PersonalFood, 'id'>): Observable<PersonalFood> {
    return id
      ? this.http.put<PersonalFood>(`${apiUrl}nutrition/foods/${id}`, food)
      : this.http.post<PersonalFood>(`${apiUrl}nutrition/foods`, food);
  }
  deleteFood(id: string): Observable<void> {
    return this.http.delete<void>(`${apiUrl}nutrition/foods/${id}`);
  }
  saveIngredient(id: string, profile: NutritionProfile): Observable<void> {
    return this.http.put<void>(`${apiUrl}ingredients/${id}/nutrition`, profile);
  }
  clearIngredient(id: string): Observable<void> {
    return this.http.delete<void>(`${apiUrl}ingredients/${id}/nutrition`);
  }
  dataset(query: string): Observable<NutritionDataset> {
    return this.http.get<NutritionDataset>(`${apiUrl}nutrition/dataset`, { params: { query, limit: 100 } });
  }
  importDataset(matches: { ingredientId: string; foodId: string }[]): Observable<void> {
    return this.http.post<void>(`${apiUrl}nutrition/dataset/import`, { matches });
  }
}
