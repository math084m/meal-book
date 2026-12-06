import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { CatalogService } from './catalog.service';
import { I18nService } from './i18n.service';
import { PlanComponent } from './plan.component';
import { PlanService } from './plan.service';

describe('PlanComponent custom goods', () => {
  let fixture: ComponentFixture<PlanComponent>;
  let saved: Subject<unknown>;
  let addCustom: jasmine.Spy;

  beforeEach(async () => {
    saved = new Subject<unknown>();
    addCustom = jasmine.createSpy('addCustom').and.returnValue(saved);
    TestBed.configureTestingModule({
      imports: [PlanComponent],
      providers: [
        provideRouter([]),
        { provide: PlanService, useValue: {
          plan: signal({ entries: [], sections: [] }),
          live: signal(false),
          suggestions: signal([]),
          pantryError: signal(false),
          addCustom
        } },
        { provide: CatalogService, useValue: {
          shopSectionOptions: signal([{ value: 'nonfood', label: 'Non-food' }])
        } },
        { provide: I18nService, useValue: { t: (key: string) => key } }
      ]
    });
    fixture = TestBed.createComponent(PlanComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    for (const [selector, value] of [
      ['.custom-name', 'Soap'], ['.custom-qty', '2'], ['.custom-unit', 'bottle']
    ]) {
      const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
  });

  it('clears name, quantity and unit only after a successful add', async () => {
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(addCustom).toHaveBeenCalledOnceWith('Soap', 2, 'bottle', 'nonfood');
    expect(fixture.componentInstance.customQuantity).toBe(2);
    expect(fixture.componentInstance.customUnit).toBe('bottle');

    saved.next(null);
    saved.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    for (const selector of ['.custom-name', '.custom-qty', '.custom-unit']) {
      expect((fixture.nativeElement.querySelector(selector) as HTMLInputElement).value).toBe('');
    }
    expect(fixture.componentInstance.customSection).toBe('nonfood');
  });

  it('keeps entered goods and amounts when saving fails', () => {
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    saved.error(new Error('Save failed'));

    expect(fixture.componentInstance.customName).toBe('Soap');
    expect(fixture.componentInstance.customQuantity).toBe(2);
    expect(fixture.componentInstance.customUnit).toBe('bottle');
    expect(fixture.componentInstance.customError()).toBeTrue();
  });
});
