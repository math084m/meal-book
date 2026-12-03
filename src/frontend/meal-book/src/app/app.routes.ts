import { Routes } from '@angular/router';
import { HomeComponent } from './home.component';
import { adminGuard, userGuard } from './auth.guard';

// Everything except the landing page is lazy-loaded to keep the initial bundle small.
export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'recipes', loadComponent: () => import('./recipe-list.component').then(m => m.RecipeListComponent) },
  { path: 'recipes/:id', loadComponent: () => import('./recipe-detail.component').then(m => m.RecipeDetailComponent) },
  { path: 'recipes/:id/cook', loadComponent: () => import('./cook-mode.component').then(m => m.CookModeComponent) },
  { path: 'login', loadComponent: () => import('./login.component').then(m => m.LoginComponent) },
  { path: 'register', loadComponent: () => import('./register.component').then(m => m.RegisterComponent) },
  { path: 'profile', loadComponent: () => import('./profile.component').then(m => m.ProfileComponent), canActivate: [userGuard] },
  { path: 'history', loadComponent: () => import('./cooking-history.component').then(m => m.CookingHistoryComponent), canActivate: [userGuard] },
  { path: 'nutrition', loadComponent: () => import('./nutrition-tracker.component').then(m => m.NutritionTrackerComponent), canActivate: [userGuard] },
  { path: 'admin/nutrition-import', loadComponent: () => import('./nutrition-import.component').then(m => m.NutritionImportComponent), canActivate: [adminGuard] },
  { path: 'plan', loadComponent: () => import('./plan.component').then(m => m.PlanComponent), canActivate: [userGuard] },
  { path: 'plan/week', loadComponent: () => import('./week-planner.component').then(m => m.WeekPlannerComponent), canActivate: [userGuard] },
  { path: 'admin/recipes/new', loadComponent: () => import('./admin-recipe-form.component').then(m => m.AdminRecipeFormComponent), canActivate: [adminGuard] },
  { path: 'admin/recipes/drafts', loadComponent: () => import('./admin-drafts.component').then(m => m.AdminDraftsComponent), canActivate: [adminGuard] },
  { path: 'admin/ingredients', loadComponent: () => import('./admin-ingredients.component').then(m => m.AdminIngredientsComponent), canActivate: [adminGuard] },
  { path: 'admin/recipes/:id/edit', loadComponent: () => import('./admin-recipe-form.component').then(m => m.AdminRecipeFormComponent), canActivate: [adminGuard] },
  { path: '**', redirectTo: '' }
];
