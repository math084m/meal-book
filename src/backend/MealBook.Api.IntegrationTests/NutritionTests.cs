using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using MealBook.Application.Nutrition;
using MealBook.Domain.Nutrition;
using Xunit;

namespace MealBook.Api.IntegrationTests;

public sealed class NutritionCalculationTests
{
    [Theory]
    [InlineData("kg", 0.1, 100)]
    [InlineData("mg", 100000, 100)]
    [InlineData("tbsp", 2, 30)]
    [InlineData("spsk", 2, 30)]
    [InlineData("tsp", 2, 10)]
    [InlineData("dl", 1, 100)]
    [InlineData("pinch", 16, 5)]
    [InlineData("knivspids", 16, 5)]
    [InlineData("dash", 8, 5)]
    [InlineData("pieces", 2, 50)]
    public void ConvertsMetricAmountsWithExplicitDensityAndPieceWeight(string unit, decimal amount, decimal calories)
    {
        var profile = new NutritionProfile("g", 100, 10, 20, 0, GramsPerPiece: 25, GramsPerMl: 1);
        Assert.Equal(calories, profile.ForAmount(amount, unit)!.Calories);
    }

    [Fact]
    public void UnknownConversionsAndNutrientsNeverBecomeZero()
    {
        var profile = new NutritionProfile("g", 100, null, 0, 0);
        Assert.Null(profile.ForAmount(1, "tbsp"));
        Assert.Null(profile.ForAmount(1, "pieces"));
        Assert.Null(profile.ForAmount(1, "cup"));
        var total = NutritionAmounts.Total([profile.ForAmount(100, "g")!, NutritionAmounts.Zero]);
        Assert.Equal(100, total.Calories);
        Assert.Null(total.Protein);
        Assert.Equal(0, total.Carbohydrates);
        var liquid = profile with { BasisUnit = "ml", GramsPerMl = 2 };
        Assert.Equal(50, liquid.ForAmount(100, "g")!.Calories);
    }

    [Fact]
    public void DanishCultureValidatesFractionalProfileLimits()
    {
        var before = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("da-DK");
            var profile = new NutritionProfileRequest { GramsPerPiece = 0.5m, GramsPerMl = 0.9m };
            Assert.True(Validator.TryValidateObject(profile, new(profile), [], true));
        }
        finally { CultureInfo.CurrentCulture = before; }
    }
}

[Collection(ApiCollection.Name)]
public sealed class NutritionApiTests(MealBookApiFixture fixture)
{
    [Fact]
    public async Task RecipeRecalculatesFromIngredientsButPreservesFallback()
    {
        using var admin = await ClientAsync(admin: true);
        using var user = await ClientAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync("/api/nutrition/dataset")).StatusCode);
        var ingredientId = await IngredientAsync(admin);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.PutAsJsonAsync(
            $"/api/ingredients/{ingredientId}/nutrition", Profile(100))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync(
            $"/api/ingredients/{ingredientId}/nutrition", Profile(100))).StatusCode);
        var optionalId = await IngredientAsync(admin);
        var name = $"Nutrition {Guid.NewGuid():N}";
        var recipe = await JsonAsync(await admin.PostAsJsonAsync("/api/recipes", new
        {
            name, servings = 2, caloriesPerServing = 777, proteinGramsPerServing = 77,
            carbohydratesGramsPerServing = 77, fatGramsPerServing = 7, isPublished = true,
            ingredients = new[]
            {
                new { ingredientId, quantity = 300, unit = "g", section = "Main", excludeFromNutrition = false },
                new { ingredientId = optionalId, quantity = 1, unit = "pinch", section = "Optional", excludeFromNutrition = true }
            },
            steps = new[] { "Cook." }
        }));
        var recipeId = recipe.GetProperty("id").GetGuid();
        Assert.Equal(150, recipe.GetProperty("caloriesPerServing").GetInt32());
        Assert.True(recipe.GetProperty("nutritionCalculation").GetProperty("isComplete").GetBoolean());
        Assert.Equal(777, recipe.GetProperty("manualNutrition").GetProperty("calories").GetInt32());
        var filtered = await JsonAsync(await user.GetAsync($"/api/recipes?search={Uri.EscapeDataString(name)}&maxCalories=200"));
        Assert.Contains(filtered.EnumerateArray(), item => item.GetProperty("id").GetGuid() == recipeId);
        await admin.PutAsJsonAsync($"/api/ingredients/{ingredientId}/nutrition", Profile(200));
        recipe = await JsonAsync(await admin.GetAsync($"/api/recipes/{recipeId}"));
        Assert.Equal(300, recipe.GetProperty("caloriesPerServing").GetInt32());
        filtered = await JsonAsync(await user.GetAsync($"/api/recipes?search={Uri.EscapeDataString(name)}&maxCalories=200"));
        Assert.DoesNotContain(filtered.EnumerateArray(), item => item.GetProperty("id").GetGuid() == recipeId);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/ingredients/{ingredientId}/nutrition")).StatusCode);
        recipe = await JsonAsync(await admin.GetAsync($"/api/recipes/{recipeId}"));
        Assert.Equal(777, recipe.GetProperty("caloriesPerServing").GetInt32());
        Assert.False(recipe.GetProperty("nutritionCalculation").GetProperty("isComplete").GetBoolean());
        Assert.Single(recipe.GetProperty("nutritionCalculation").GetProperty("missingIngredients").EnumerateArray());
    }

    [Fact]
    public async Task DatasetImportsOnlyReviewedMatchesAndRejectsBadBatchWithoutPartialWrites()
    {
        using var admin = await ClientAsync(admin: true);
        var first = await IngredientAsync(admin);
        var second = await IngredientAsync(admin);
        await admin.PutAsJsonAsync($"/api/ingredients/{first}/nutrition", Profile(123));
        var dataset = await JsonAsync(await admin.GetAsync("/api/nutrition/dataset?query=apple&limit=5"));
        Assert.Equal("https://creativecommons.org/licenses/by/4.0/", dataset.GetProperty("licenseUrl").GetString());
        Assert.True(dataset.GetProperty("totalCount").GetInt32() > 1000);
        var food = dataset.GetProperty("foods")[0];
        var foodId = food.GetProperty("id").GetString()!;
        foreach (var invalid in new object[]
        {
            new { matches = new object?[] { null } },
            new { matches = Array.Empty<object>() },
            new { matches = new[] { new { ingredientId = first, foodId = (string?)null } } }
        })
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/nutrition/dataset/import", invalid)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/nutrition/dataset/import", new
        {
            matches = new[] { new { ingredientId = first, foodId }, new { ingredientId = second, foodId = "not-a-food" } }
        })).StatusCode);
        Assert.Equal(123, (await CatalogIngredientAsync(admin, first)).GetProperty("nutrition").GetProperty("caloriesPer100").GetDecimal());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/nutrition/dataset/import", new
        {
            matches = new[] { new { ingredientId = first, foodId }, new { ingredientId = first, foodId } }
        })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsJsonAsync("/api/nutrition/dataset/import", new
        {
            matches = new[] { new { ingredientId = first, foodId } }
        })).StatusCode);
        var imported = (await CatalogIngredientAsync(admin, first)).GetProperty("nutrition");
        Assert.Equal(foodId, imported.GetProperty("sourceFoodId").GetString());
        Assert.Equal(food.GetProperty("nutrition").GetProperty("carbohydratesPer100").GetDecimal(),
            imported.GetProperty("carbohydratesPer100").GetDecimal());
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PutAsJsonAsync($"/api/ingredients/{first}/nutrition", imported)).StatusCode);
        Assert.Equal(foodId, (await CatalogIngredientAsync(admin, first)).GetProperty("nutrition").GetProperty("sourceFoodId").GetString());
        Assert.Equal(JsonValueKind.Null, (await CatalogIngredientAsync(admin, second)).GetProperty("nutrition").ValueKind);
    }

    private static object Profile(int calories) =>
        new { basisUnit = "g", caloriesPer100 = calories, proteinPer100 = 10, carbohydratesPer100 = 20, fatPer100 = 0 };

    private async Task<HttpClient> ClientAsync(bool admin = false)
    {
        var client = fixture.Factory.CreateClient();
        var email = admin ? "admin@mealbook.test" : $"nutrition-{Guid.NewGuid():N}@mealbook.test";
        var password = admin ? "TestAdmin12345" : "UserPassword123";
        if (!admin)
            (await client.PostAsJsonAsync("/api/auth/register",
                new { email, password, displayName = $"Cook {Guid.NewGuid():N}"[..20] })).EnsureSuccessStatusCode();
        var login = await JsonAsync(await client.PostAsJsonAsync("/api/identity/login?useCookies=false", new { email, password }));
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.GetProperty("accessToken").GetString());
        return client;
    }

    private static async Task<Guid> IngredientAsync(HttpClient client) =>
        (await JsonAsync(await client.PostAsJsonAsync("/api/ingredients",
            new { nameEn = $"Nutrition ingredient {Guid.NewGuid():N}", nameDa = "Test" }))).GetProperty("id").GetGuid();

    private static async Task<JsonElement> CatalogIngredientAsync(HttpClient client, Guid id) =>
        (await JsonAsync(await client.GetAsync("/api/ingredients"))).EnumerateArray().Single(item => item.GetProperty("id").GetGuid() == id);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response)
    {
        using (response)
        {
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {text}");
            using var json = JsonDocument.Parse(text);
            return json.RootElement.Clone();
        }
    }
}
