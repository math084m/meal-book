using System.ComponentModel.DataAnnotations;
using MealBook.Application.Nutrition;
using MealBook.Application.Recipes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace MealBook.Api.Controllers;

[ApiController]
[Route("api/nutrition")]
[Authorize]
public sealed class NutritionController(INutritionRepository nutrition, INutritionDataset dataset) : ControllerBase
{
    [HttpPut("/api/ingredients/{id:guid}/nutrition")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Ingredient(Guid id, NutritionProfileRequest request, CancellationToken cancellationToken) =>
        await nutrition.SetIngredientAsync(id, request.ToProfile(), cancellationToken) ? NoContent() : NotFound();

    [HttpDelete("/api/ingredients/{id:guid}/nutrition")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> ClearIngredient(Guid id, CancellationToken cancellationToken) =>
        await nutrition.SetIngredientAsync(id, null, cancellationToken) ? NoContent() : NotFound();

    [HttpGet("dataset")]
    [Authorize(Roles = "Admin")]
    public IActionResult Dataset([FromQuery, StringLength(200)] string? query, [FromQuery, Range(1, 100)] int limit = 50) =>
        Ok(dataset.Search(query, limit));

    [HttpPost("dataset/import")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Import(DatasetImportRequest request, CancellationToken cancellationToken)
    {
        try
        {
            await nutrition.ImportDatasetAsync(request.Matches, cancellationToken);
            return NoContent();
        }
        catch (KeyNotFoundException) { return NotFound(); }
        catch (RecipeValidationException exception) { return BadRequest(new ProblemDetails { Title = exception.Message }); }
    }
}
