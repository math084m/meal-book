using MealBook.Domain.Nutrition;
using MealBook.Domain.Recipes;

namespace MealBook.Application.Nutrition;

public sealed record RecipeNutritionCalculation(NutritionAmounts? PerServing, IReadOnlyList<string> MissingIngredients)
{
    public bool IsComplete => PerServing?.IsComplete == true;
}

public static class RecipeNutritionCalculator
{
    public static RecipeNutritionCalculation Calculate(Recipe recipe, IReadOnlyDictionary<Guid, Ingredient> catalog)
    {
        var missing = new List<string>();
        var amounts = new List<NutritionAmounts>();
        foreach (var item in recipe.Ingredients.Where(item => !item.ExcludeFromNutrition))
        {
            var profile = item.IngredientId is { } id && catalog.TryGetValue(id, out var ingredient)
                ? ingredient.Nutrition : null;
            var nutrition = profile?.ForAmount(item.Quantity, item.Unit);
            if (nutrition?.IsComplete != true)
            {
                missing.Add(item.Name);
            }
            else
            {
                amounts.Add(nutrition);
            }
        }

        if (missing.Count > 0 || amounts.Count == 0)
        {
            return new(null, missing);
        }

        var total = NutritionAmounts.Total(amounts).Scale(1m / recipe.Servings);
        if (total.Calories > 10000 || total.Protein > 1000 || total.Carbohydrates > 1000 || total.Fat > 1000)
        {
            return new(null, [recipe.Name]);
        }
        return new(total, []);
    }

    public static int? Round(decimal? value) =>
        value.HasValue ? (int)decimal.Round(value.Value, 0, MidpointRounding.AwayFromZero) : null;
}
