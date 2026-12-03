using System.Text.Json;
using MealBook.Application.Nutrition;

namespace MealBook.Infrastructure.Nutrition;

public sealed class NutritionDataset : INutritionDataset
{
    private readonly IReadOnlyDictionary<string, DatasetFood> foods;

    public NutritionDataset()
    {
        using var stream = typeof(NutritionDataset).Assembly
            .GetManifestResourceStream("MealBook.Infrastructure.Nutrition.dtu-6.1.json")
            ?? throw new InvalidOperationException("The bundled DTU nutrition dataset is missing.");
        foods = JsonSerializer.Deserialize<DatasetFood[]>(stream)!.ToDictionary(food => food.Id);
    }

    public DatasetResponse Search(string? query, int limit)
    {
        var term = query?.Trim() ?? string.Empty;
        var results = foods.Values.Where(food => food.NameEn.Contains(term, StringComparison.OrdinalIgnoreCase)
            || food.NameDa.Contains(term, StringComparison.OrdinalIgnoreCase) || food.Id == term)
            .OrderBy(food => food.NameEn, StringComparer.OrdinalIgnoreCase).Take(Math.Clamp(limit, 1, 100)).ToArray();
        return new("DTU FCDB 6.1",
            "Marija Langwagen, Jette Jakobsen and Anders Poulsen: The Danish Food Composition Database, version 6.1, May 2026, National Food Institute, Technical University of Denmark. EU labelling values extracted; other nutrients omitted.",
            "https://doi.org/10.11583/DTU.32312844", "https://creativecommons.org/licenses/by/4.0/",
            foods.Count, results);
    }

    public DatasetFood? Find(string id) => foods.GetValueOrDefault(id);
}
