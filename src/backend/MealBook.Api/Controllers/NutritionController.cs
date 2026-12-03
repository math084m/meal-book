using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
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
    private string? UserId => User.FindFirstValue(ClaimTypes.NameIdentifier);

    [HttpGet("diary")]
    public async Task<IActionResult> Diary([FromQuery] DateOnly date, CancellationToken cancellationToken)
    {
        if (date.Year is < 1900 or > 2200) return BadRequest();
        return UserId is not { } userId ? Unauthorized()
            : Ok(await nutrition.GetDiaryAsync(userId, date, cancellationToken));
    }

    [HttpPost("diary")]
    public async Task<IActionResult> Add(DiaryEntryRequest request, CancellationToken cancellationToken)
    {
        if (UserId is not { } userId) return Unauthorized();
        try
        {
            return StatusCode(StatusCodes.Status201Created,
                await nutrition.AddEntryAsync(userId, request, cancellationToken));
        }
        catch (KeyNotFoundException) { return NotFound(); }
        catch (RecipeValidationException exception) { return BadRequest(new ProblemDetails { Title = exception.Message }); }
    }

    [HttpPut("diary/{id:guid}")]
    public async Task<IActionResult> Update(Guid id, DiaryAmountRequest request, CancellationToken cancellationToken)
    {
        if (UserId is not { } userId) return Unauthorized();
        var entry = await nutrition.UpdateEntryAsync(userId, id, request, cancellationToken);
        return entry is null ? NotFound() : Ok(entry);
    }

    [HttpDelete("diary/{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken) =>
        UserId is not { } userId ? Unauthorized()
            : await nutrition.DeleteEntryAsync(userId, id, cancellationToken) ? NoContent() : NotFound();

    [HttpPut("goals")]
    public async Task<IActionResult> Goals(NutritionAmountsRequest request, CancellationToken cancellationToken)
    {
        if (UserId is not { } userId) return Unauthorized();
        await nutrition.SetGoalsAsync(userId, request.ToAmounts(), cancellationToken);
        return NoContent();
    }

    [HttpGet("foods")]
    public async Task<IActionResult> Foods(CancellationToken cancellationToken) =>
        UserId is not { } userId ? Unauthorized() : Ok(await nutrition.GetFoodsAsync(userId, cancellationToken));

    [HttpPost("foods")]
    public async Task<IActionResult> AddFood(UserFoodRequest request, CancellationToken cancellationToken) =>
        UserId is not { } userId ? Unauthorized()
            : StatusCode(StatusCodes.Status201Created, await nutrition.SaveFoodAsync(userId, null, request, cancellationToken));

    [HttpPut("foods/{id:guid}")]
    public async Task<IActionResult> UpdateFood(Guid id, UserFoodRequest request, CancellationToken cancellationToken)
    {
        if (UserId is not { } userId) return Unauthorized();
        try { return Ok(await nutrition.SaveFoodAsync(userId, id, request, cancellationToken)); }
        catch (KeyNotFoundException) { return NotFound(); }
    }

    [HttpDelete("foods/{id:guid}")]
    public async Task<IActionResult> DeleteFood(Guid id, CancellationToken cancellationToken) =>
        UserId is not { } userId ? Unauthorized()
            : await nutrition.DeleteFoodAsync(userId, id, cancellationToken) ? NoContent() : NotFound();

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
