using System.Text.Json;
using MealBook.Application.Nutrition;
using MealBook.Application.Recipes;
using MealBook.Domain.Nutrition;
using MealBook.Domain.Recipes;
using Microsoft.EntityFrameworkCore;

namespace MealBook.Infrastructure.Data;

public sealed class NutritionRepository(RecipeDbContext db, IRecipeService recipes, INutritionDataset dataset)
    : INutritionRepository
{
    public async Task<bool> SetIngredientAsync(Guid id, NutritionProfile? nutrition, CancellationToken cancellationToken)
    {
        var ingredient = await db.Set<Ingredient>().SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (ingredient is null) return false;
        ingredient.SetNutrition(nutrition);
        await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<DiaryResponse> GetDiaryAsync(string userId, DateOnly date, CancellationToken cancellationToken)
    {
        var entries = await db.Set<FoodDiaryEntry>().AsNoTracking()
            .Where(item => item.UserId == userId && item.Date == date)
            .OrderBy(item => item.Meal).ThenBy(item => item.Name).ThenBy(item => item.Id)
            .ToListAsync(cancellationToken);
        var goals = await db.Set<NutritionGoal>().AsNoTracking()
            .SingleOrDefaultAsync(item => item.UserId == userId, cancellationToken);
        var response = entries.Select(ToResponse).ToArray();
        return new(date, response, NutritionAmounts.Total(response.Select(item => item.Nutrition)),
            NutritionAmounts.Total(response.Select(item => item.Nutrition), knownOnly: true),
            goals?.Values ?? NutritionAmounts.Unknown);
    }

    public async Task<DiaryEntryResponse> AddEntryAsync(
        string userId, DiaryEntryRequest request, CancellationToken cancellationToken)
    {
        var entry = new FoodDiaryEntry
        {
            Id = Guid.NewGuid(), UserId = userId, Date = request.Date, Meal = request.Meal,
            Quantity = request.Quantity, Unit = request.Unit.Trim()
        };
        if (request.RecipeId is { } recipeId)
        {
            var recipe = await recipes.GetByIdAsync(recipeId, null, cancellationToken);
            if (recipe is null || !recipe.IsPublished) throw new KeyNotFoundException();
            entry.Name = recipe.Name;
            entry.SourceKind = "recipe";
            entry.SourceId = recipeId;
            entry.PerUnit = recipe.NutritionCalculation?.PerServing ?? new(
                recipe.CaloriesPerServing, recipe.ProteinGramsPerServing,
                recipe.CarbohydratesGramsPerServing, recipe.FatGramsPerServing);
        }
        else if (request.IngredientId is { } ingredientId)
        {
            var ingredient = await db.Set<Ingredient>().AsNoTracking()
                .SingleOrDefaultAsync(item => item.Id == ingredientId, cancellationToken)
                ?? throw new KeyNotFoundException();
            entry.Name = ingredient.NameEn;
            entry.SourceKind = "ingredient";
            entry.SourceId = ingredientId;
            entry.PerUnit = PerUnit(ingredient.Nutrition, entry.Unit);
        }
        else if (request.FoodId is { } foodId)
        {
            var food = await db.Set<UserFood>().AsNoTracking()
                .SingleOrDefaultAsync(item => item.Id == foodId && item.UserId == userId, cancellationToken)
                ?? throw new KeyNotFoundException();
            entry.Name = string.IsNullOrWhiteSpace(food.Brand) ? food.Name : $"{food.Brand}: {food.Name}";
            entry.SourceKind = "food";
            entry.SourceId = foodId;
            entry.PerUnit = PerUnit(food.Nutrition, entry.Unit);
        }
        else
        {
            entry.Name = request.Name!.Trim();
            entry.SourceKind = "manual";
            entry.PerUnit = request.Nutrition!.ToAmounts();
        }
        db.Add(entry);
        await db.SaveChangesAsync(cancellationToken);
        return ToResponse(entry);
    }

    private static NutritionAmounts PerUnit(NutritionProfile? profile, string unit)
    {
        // Even an unknown food can be logged; unsupported conversions must not imply zero intake.
        if (profile is null) return NutritionAmounts.Unknown;
        return profile.ForAmount(1, unit)
            ?? throw new RecipeValidationException("This unit needs a piece weight or density. Use g/ml instead.");
    }

    public async Task<DiaryEntryResponse?> UpdateEntryAsync(
        string userId, Guid id, DiaryAmountRequest request, CancellationToken cancellationToken)
    {
        var entry = await db.Set<FoodDiaryEntry>()
            .SingleOrDefaultAsync(item => item.Id == id && item.UserId == userId, cancellationToken);
        if (entry is null) return null;
        entry.Date = request.Date;
        entry.Meal = request.Meal;
        entry.Quantity = request.Quantity;
        await db.SaveChangesAsync(cancellationToken);
        return ToResponse(entry);
    }

    public async Task<bool> DeleteEntryAsync(string userId, Guid id, CancellationToken cancellationToken) =>
        await db.Set<FoodDiaryEntry>().Where(item => item.Id == id && item.UserId == userId)
            .ExecuteDeleteAsync(cancellationToken) > 0;

    public async Task SetGoalsAsync(string userId, NutritionAmounts goals, CancellationToken cancellationToken)
    {
        var json = JsonSerializer.Serialize(goals);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO "NutritionGoals" ("UserId", "Values") VALUES ({userId}, {json}::jsonb)
            ON CONFLICT ("UserId") DO UPDATE SET "Values" = EXCLUDED."Values"
            """, cancellationToken);
    }

    public async Task<IReadOnlyList<UserFoodResponse>> GetFoodsAsync(string userId, CancellationToken cancellationToken) =>
        await db.Set<UserFood>().AsNoTracking().Where(item => item.UserId == userId)
            .OrderBy(item => item.Brand).ThenBy(item => item.Name)
            .Select(item => new UserFoodResponse(item.Id, item.Name, item.Brand, item.Nutrition))
            .ToListAsync(cancellationToken);

    public async Task<UserFoodResponse> SaveFoodAsync(
        string userId, Guid? id, UserFoodRequest request, CancellationToken cancellationToken)
    {
        var food = id.HasValue
            ? await db.Set<UserFood>().SingleOrDefaultAsync(
                item => item.Id == id && item.UserId == userId, cancellationToken) ?? throw new KeyNotFoundException()
            : new UserFood { Id = Guid.NewGuid(), UserId = userId };
        food.Name = request.Name.Trim();
        food.Brand = string.IsNullOrWhiteSpace(request.Brand) ? null : request.Brand.Trim();
        food.Nutrition = request.Nutrition.ToProfile();
        if (!id.HasValue) db.Add(food);
        await db.SaveChangesAsync(cancellationToken);
        return new(food.Id, food.Name, food.Brand, food.Nutrition);
    }

    public async Task<bool> DeleteFoodAsync(string userId, Guid id, CancellationToken cancellationToken) =>
        await db.Set<UserFood>().Where(item => item.Id == id && item.UserId == userId)
            .ExecuteDeleteAsync(cancellationToken) > 0;

    public async Task ImportDatasetAsync(IReadOnlyList<DatasetMatch> matches, CancellationToken cancellationToken)
    {
        if (matches.Select(item => item.IngredientId).Distinct().Count() != matches.Count)
            throw new RecipeValidationException("Each ingredient can only be matched once.");
        var ids = matches.Select(item => item.IngredientId).ToArray();
        var ingredients = await db.Set<Ingredient>().Where(item => ids.Contains(item.Id))
            .ToDictionaryAsync(item => item.Id, cancellationToken);
        var resolved = matches.Select(match => (
            Ingredient: ingredients.GetValueOrDefault(match.IngredientId) ?? throw new KeyNotFoundException(),
            Food: dataset.Find(match.FoodId) ?? throw new RecipeValidationException("Unknown dataset food."))).ToArray();
        foreach (var (ingredient, food) in resolved)
        {
            ingredient.SetNutrition(food.Nutrition with
            {
                GramsPerPiece = ingredient.Nutrition?.GramsPerPiece,
                GramsPerMl = ingredient.Nutrition?.GramsPerMl
            });
        }
        await db.SaveChangesAsync(cancellationToken);
    }

    private static DiaryEntryResponse ToResponse(FoodDiaryEntry entry) =>
        new(entry.Id, entry.Date, entry.Meal, entry.Name, entry.SourceKind, entry.SourceId,
            entry.Quantity, entry.Unit, entry.PerUnit.Scale(entry.Quantity));
}
