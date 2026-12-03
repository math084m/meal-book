namespace MealBook.Domain.Nutrition;

public sealed class UserFood
{
    public Guid Id { get; set; }
    public string UserId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Brand { get; set; }
    public NutritionProfile Nutrition { get; set; } = new("g", null, null, null, null);
}

public sealed class FoodDiaryEntry
{
    public Guid Id { get; set; }
    public string UserId { get; set; } = string.Empty;
    public DateOnly Date { get; set; }
    public string Meal { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string SourceKind { get; set; } = string.Empty;
    public Guid? SourceId { get; set; }
    public decimal Quantity { get; set; }
    public string Unit { get; set; } = string.Empty;
    // Keep a per-unit snapshot so later food/recipe edits never rewrite past intake.
    public NutritionAmounts PerUnit { get; set; } = NutritionAmounts.Unknown;
}

public sealed class NutritionGoal
{
    public string UserId { get; set; } = string.Empty;
    public NutritionAmounts Values { get; set; } = NutritionAmounts.Unknown;
}
