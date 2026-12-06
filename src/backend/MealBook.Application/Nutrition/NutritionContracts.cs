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
    Task ImportDatasetAsync(IReadOnlyList<DatasetMatch> matches, CancellationToken cancellationToken);
}

public interface INutritionDataset
{
    DatasetResponse Search(string? query, int limit);
    DatasetFood? Find(string id);
}
