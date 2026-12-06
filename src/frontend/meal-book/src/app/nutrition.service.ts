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

export const emptyNutritionProfile = (): NutritionProfile => ({
  basisUnit: 'g', caloriesPer100: null, proteinPer100: null, carbohydratesPer100: null,
  fatPer100: null, gramsPerPiece: null, gramsPerMl: null, source: null, sourceUrl: null
});

@Injectable({ providedIn: 'root' })
export class NutritionService {
  private readonly http = inject(HttpClient);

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
