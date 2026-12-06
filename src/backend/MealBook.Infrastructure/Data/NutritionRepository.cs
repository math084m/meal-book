using MealBook.Application.Nutrition;
using MealBook.Application.Recipes;
using MealBook.Domain.Nutrition;
using MealBook.Domain.Recipes;
using Microsoft.EntityFrameworkCore;

namespace MealBook.Infrastructure.Data;

public sealed class NutritionRepository(RecipeDbContext db, INutritionDataset dataset)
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
}
