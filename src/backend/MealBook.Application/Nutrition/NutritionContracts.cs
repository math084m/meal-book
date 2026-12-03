using System.ComponentModel.DataAnnotations;
using MealBook.Domain.Nutrition;

namespace MealBook.Application.Nutrition;

public sealed class NutritionProfileRequest : IValidatableObject
{
    [Required, RegularExpression("^(g|ml)$")]
    public string BasisUnit { get; init; } = "g";
    [Range(typeof(decimal), "0", "1000")]
    public decimal? CaloriesPer100 { get; init; }
    [Range(typeof(decimal), "0", "200")]
    public decimal? ProteinPer100 { get; init; }
    [Range(typeof(decimal), "0", "200")]
    public decimal? CarbohydratesPer100 { get; init; }
    [Range(typeof(decimal), "0", "200")]
    public decimal? FatPer100 { get; init; }
    [Range(typeof(decimal), "0.001", "1000000", ParseLimitsInInvariantCulture = true, ConvertValueInInvariantCulture = true)]
    public decimal? GramsPerPiece { get; init; }
    [Range(typeof(decimal), "0.001", "100", ParseLimitsInInvariantCulture = true, ConvertValueInInvariantCulture = true)]
    public decimal? GramsPerMl { get; init; }
    [StringLength(300)]
    public string? Source { get; init; }
    [StringLength(2048)]
    public string? SourceUrl { get; init; }
    [StringLength(100)]
    public string? SourceFoodId { get; init; }

    public NutritionProfile ToProfile() => new(BasisUnit, CaloriesPer100, ProteinPer100,
        CarbohydratesPer100, FatPer100, GramsPerPiece, GramsPerMl, Source?.Trim(), SourceUrl?.Trim(), SourceFoodId?.Trim());

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (BasisUnit == "g" && new[] { ProteinPer100, CarbohydratesPer100, FatPer100 }.Any(value => value > 100))
        {
            yield return new ValidationResult("Macros per 100 g cannot exceed 100 g.");
        }
        if (!string.IsNullOrWhiteSpace(SourceUrl)
            && (!Uri.TryCreate(SourceUrl, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")))
        {
            yield return new ValidationResult("Source URL must use HTTP or HTTPS.", [nameof(SourceUrl)]);
        }
    }
}

public sealed class UserFoodRequest
{
    [Required, StringLength(200, MinimumLength = 1)]
    public string Name { get; init; } = string.Empty;
    [StringLength(100)]
    public string? Brand { get; init; }
    [Required]
    public NutritionProfileRequest Nutrition { get; init; } = new();
}

public sealed class NutritionAmountsRequest
{
    [Range(typeof(decimal), "0", "10000")]
    public decimal? Calories { get; init; }
    [Range(typeof(decimal), "0", "1000")]
    public decimal? Protein { get; init; }
    [Range(typeof(decimal), "0", "1000")]
    public decimal? Carbohydrates { get; init; }
    [Range(typeof(decimal), "0", "1000")]
    public decimal? Fat { get; init; }

    public NutritionAmounts ToAmounts() => new(Calories, Protein, Carbohydrates, Fat);
}

public class DiaryAmountRequest : IValidatableObject
{
    [Required, Range(typeof(DateOnly), "1900-01-01", "2200-12-31", ParseLimitsInInvariantCulture = true, ConvertValueInInvariantCulture = true)]
    public DateOnly Date { get; init; }
    [Required, RegularExpression("^(breakfast|lunch|dinner|snack)$")]
    public string Meal { get; init; } = "dinner";
    [Range(typeof(decimal), "0.001", "100000", ParseLimitsInInvariantCulture = true, ConvertValueInInvariantCulture = true)]
    public decimal Quantity { get; init; } = 1;

    public virtual IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Quantity != decimal.Round(Quantity, 3))
        {
            yield return new ValidationResult("Quantity supports at most three decimal places.", [nameof(Quantity)]);
        }
    }
}

public sealed class DiaryEntryRequest : DiaryAmountRequest, IValidatableObject
{
    public Guid? RecipeId { get; init; }
    public Guid? IngredientId { get; init; }
    public Guid? FoodId { get; init; }
    [StringLength(200)]
    public string? Name { get; init; }
    [Required, StringLength(30)]
    public string Unit { get; init; } = "serving";
    public NutritionAmountsRequest? Nutrition { get; init; }

    public override IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        foreach (var result in base.Validate(validationContext)) yield return result;
        var count = (RecipeId.HasValue ? 1 : 0) + (IngredientId.HasValue ? 1 : 0)
            + (FoodId.HasValue ? 1 : 0) + (!string.IsNullOrWhiteSpace(Name) ? 1 : 0);
        if (count != 1)
        {
            yield return new ValidationResult("Choose exactly one recipe, ingredient, personal food or manual name.");
        }
        if (RecipeId.HasValue && Unit != "serving")
        {
            yield return new ValidationResult("Recipe quantities are servings.", [nameof(Unit)]);
        }
        if (!string.IsNullOrWhiteSpace(Name) && Nutrition is null)
        {
            yield return new ValidationResult("Manual entries require nutrition values.", [nameof(Nutrition)]);
        }
    }
}

public sealed record UserFoodResponse(Guid Id, string Name, string? Brand, NutritionProfile Nutrition);
public sealed record DiaryEntryResponse(Guid Id, DateOnly Date, string Meal, string Name,
    string SourceKind, Guid? SourceId, decimal Quantity, string Unit, NutritionAmounts Nutrition);
public sealed record DiaryResponse(DateOnly Date, IReadOnlyList<DiaryEntryResponse> Entries,
    NutritionAmounts Totals, NutritionAmounts KnownTotals, NutritionAmounts Goals);

public sealed record DatasetFood(string Id, string NameEn, string NameDa, NutritionProfile Nutrition);
public sealed record DatasetResponse(string Name, string Citation, string SourceUrl, string LicenseUrl,
    int TotalCount, IReadOnlyList<DatasetFood> Foods);
public sealed record DatasetMatch(Guid IngredientId, [Required, StringLength(100)] string FoodId);
public sealed class DatasetImportRequest : IValidatableObject
{
    [Required, MinLength(1), MaxLength(100)]
    public List<DatasetMatch> Matches { get; init; } = [];

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Matches.Any(match => match is null))
        {
            yield return new ValidationResult("Every match must specify an ingredient and dataset food.", [nameof(Matches)]);
        }
    }
}

public interface INutritionRepository
{
    Task<bool> SetIngredientAsync(Guid id, NutritionProfile? nutrition, CancellationToken cancellationToken);
    Task<DiaryResponse> GetDiaryAsync(string userId, DateOnly date, CancellationToken cancellationToken);
    Task<DiaryEntryResponse> AddEntryAsync(string userId, DiaryEntryRequest request, CancellationToken cancellationToken);
    Task<DiaryEntryResponse?> UpdateEntryAsync(string userId, Guid id, DiaryAmountRequest request, CancellationToken cancellationToken);
    Task<bool> DeleteEntryAsync(string userId, Guid id, CancellationToken cancellationToken);
    Task SetGoalsAsync(string userId, NutritionAmounts goals, CancellationToken cancellationToken);
    Task<IReadOnlyList<UserFoodResponse>> GetFoodsAsync(string userId, CancellationToken cancellationToken);
    Task<UserFoodResponse> SaveFoodAsync(string userId, Guid? id, UserFoodRequest request, CancellationToken cancellationToken);
    Task<bool> DeleteFoodAsync(string userId, Guid id, CancellationToken cancellationToken);
    Task ImportDatasetAsync(IReadOnlyList<DatasetMatch> matches, CancellationToken cancellationToken);
}

public interface INutritionDataset
{
    DatasetResponse Search(string? query, int limit);
    DatasetFood? Find(string id);
}
