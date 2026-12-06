using System.Text.Json.Serialization;

namespace MealBook.Domain.Nutrition;

public sealed record NutritionAmounts(decimal? Calories, decimal? Protein, decimal? Carbohydrates, decimal? Fat)
{
    public static readonly NutritionAmounts Unknown = new(null, null, null, null);
    public static readonly NutritionAmounts Zero = new(0, 0, 0, 0);

    [JsonIgnore]
    public bool IsComplete => Calories.HasValue && Protein.HasValue && Carbohydrates.HasValue && Fat.HasValue;

    public NutritionAmounts Scale(decimal factor) =>
        new(Calories * factor, Protein * factor, Carbohydrates * factor, Fat * factor);

    public static NutritionAmounts Total(IEnumerable<NutritionAmounts> items)
    {
        var values = items.ToArray();
        decimal? Sum(Func<NutritionAmounts, decimal?> select) =>
            values.All(value => select(value).HasValue)
                ? values.Sum(value => select(value) ?? 0)
                : null;
        return new(Sum(value => value.Calories), Sum(value => value.Protein),
            Sum(value => value.Carbohydrates), Sum(value => value.Fat));
    }
}

public sealed record NutritionProfile(
    string BasisUnit,
    decimal? CaloriesPer100,
    decimal? ProteinPer100,
    decimal? CarbohydratesPer100,
    decimal? FatPer100,
    decimal? GramsPerPiece = null,
    decimal? GramsPerMl = null,
    string? Source = null,
    string? SourceUrl = null,
    string? SourceFoodId = null)
{
    [JsonIgnore]
    public NutritionAmounts Values => new(CaloriesPer100, ProteinPer100, CarbohydratesPer100, FatPer100);

    public NutritionAmounts? ForAmount(decimal quantity, string unit)
    {
        decimal? grams = null;
        decimal? millilitres = null;
        switch (unit.Trim().ToLowerInvariant())
        {
            case "g": case "gram": case "grams": grams = quantity; break;
            case "kg": grams = quantity * 1000; break;
            case "mg": grams = quantity / 1000; break;
            case "ml": millilitres = quantity; break;
            case "cl": millilitres = quantity * 10; break;
            case "dl": millilitres = quantity * 100; break;
            case "l": case "litre": case "litres": millilitres = quantity * 1000; break;
            case "pinch": case "pinches": case "knivspids": millilitres = quantity * 0.3125m; break;
            case "dash": millilitres = quantity * 0.625m; break;
            case "tsp": case "tsk": millilitres = quantity * 5; break;
            case "tbsp": case "spsk": millilitres = quantity * 15; break;
            case "piece": case "pieces": case "stk": case "clove": case "cloves": case "fed":
                grams = quantity * GramsPerPiece; break;
        }

        if (GramsPerMl is > 0)
        {
            grams ??= millilitres * GramsPerMl;
            millilitres ??= grams / GramsPerMl;
        }

        var amount = BasisUnit == "g" ? grams : millilitres;
        return amount.HasValue ? Values.Scale(amount.Value / 100) : null;
    }
}
