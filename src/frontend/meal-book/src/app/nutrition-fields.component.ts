import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService, TranslationKey } from './i18n.service';
import { NutritionAmounts, NutritionProfile } from './nutrition.service';

export const nutritionFields: { key: keyof NutritionAmounts; label: TranslationKey; unit: string }[] = [
  { key: 'calories', label: 'nutrition.calories', unit: 'kcal' },
  { key: 'protein', label: 'nutrition.protein', unit: 'g' },
  { key: 'carbohydrates', label: 'nutrition.carbohydrates', unit: 'g' },
  { key: 'fat', label: 'nutrition.fat', unit: 'g' }
];

@Component({
  selector: 'app-nutrition-fields',
  imports: [FormsModule],
  template: `
    <div class="nutrition-fields">
      @for (field of fields; track field.key) {
        <label>{{ i18n.t(field.label) }} ({{ field.unit }})
          <input type="number" min="0" [max]="field.key === 'calories' ? calorieMax : macroMax" step="0.01"
            [ngModel]="value[field.key]" (ngModelChange)="change(field.key, $event)" [ngModelOptions]="{standalone: true}" />
        </label>
      }
    </div>
  `,
  styles: `.nutrition-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 1rem; }`
})
export class NutritionFieldsComponent {
  readonly i18n = inject(I18nService);
  readonly fields = nutritionFields;
  @Input({ required: true }) value!: NutritionAmounts;
  @Input() calorieMax = 10000;
  @Input() macroMax = 1000;
  @Output() valueChange = new EventEmitter<NutritionAmounts>();

  change(key: keyof NutritionAmounts, value: number | null): void {
    this.valueChange.emit({ ...this.value, [key]: value });
  }
}

@Component({
  selector: 'app-nutrition-profile',
  imports: [FormsModule, NutritionFieldsComponent],
  template: `
    <p class="field-hint">{{ i18n.t('nutrition.euHelp') }}</p>
    <label>{{ i18n.t('nutrition.basis') }}
      <select [ngModel]="value.basisUnit" (ngModelChange)="change('basisUnit', $event)" [ngModelOptions]="{standalone: true}">
        <option value="g">100 g</option><option value="ml">100 ml</option>
      </select>
    </label>
    <app-nutrition-fields [value]="amounts" (valueChange)="setAmounts($event)" [calorieMax]="1000" [macroMax]="value.basisUnit === 'g' ? 100 : 200" />
    <div class="conversion-fields">
      <label>{{ i18n.t('nutrition.pieceWeight') }}
        <input type="number" min="0.001" max="1000000" step="0.001" [ngModel]="value.gramsPerPiece"
          (ngModelChange)="change('gramsPerPiece', $event)" [ngModelOptions]="{standalone: true}" />
      </label>
      <label>{{ i18n.t('nutrition.density') }}
        <input type="number" min="0.001" max="100" step="0.001" [ngModel]="value.gramsPerMl"
          (ngModelChange)="change('gramsPerMl', $event)" [ngModelOptions]="{standalone: true}" />
      </label>
      <label>{{ i18n.t('nutrition.source') }}
        <input maxlength="300" [ngModel]="value.source" (ngModelChange)="change('source', $event)" [ngModelOptions]="{standalone: true}" />
      </label>
      <label>{{ i18n.t('nutrition.sourceUrl') }}
        <input type="url" maxlength="2048" [ngModel]="value.sourceUrl" (ngModelChange)="change('sourceUrl', $event)" [ngModelOptions]="{standalone: true}" />
      </label>
    </div>
    <p class="field-hint">{{ i18n.t('nutrition.conversionHelp') }}</p>
  `,
  styles: `
    :host { display: block; } app-nutrition-fields { display: block; margin: 1rem 0; }
    .conversion-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 1rem; }
  `
})
export class NutritionProfileComponent {
  readonly i18n = inject(I18nService);
  @Input({ required: true }) value!: NutritionProfile;
  @Output() valueChange = new EventEmitter<NutritionProfile>();

  get amounts(): NutritionAmounts {
    return { calories: this.value.caloriesPer100, protein: this.value.proteinPer100,
      carbohydrates: this.value.carbohydratesPer100, fat: this.value.fatPer100 };
  }
  change<K extends keyof NutritionProfile>(key: K, value: NutritionProfile[K]): void {
    this.valueChange.emit({ ...this.value, [key]: value });
  }
  setAmounts(value: NutritionAmounts): void {
    this.valueChange.emit({ ...this.value, caloriesPer100: value.calories, proteinPer100: value.protein,
      carbohydratesPer100: value.carbohydrates, fatPer100: value.fat });
  }
}
