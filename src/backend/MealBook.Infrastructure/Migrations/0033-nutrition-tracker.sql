ALTER TABLE "Ingredients" ADD COLUMN "Nutrition" jsonb NULL;
ALTER TABLE "RecipeIngredientEntity" ADD COLUMN "ExcludeFromNutrition" boolean NOT NULL DEFAULT false;

CREATE TABLE "UserFoods" (
    "Id" uuid PRIMARY KEY,
    "UserId" character varying(450) NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
    "Name" character varying(200) NOT NULL,
    "Brand" character varying(100) NULL,
    "Nutrition" jsonb NOT NULL
);
CREATE INDEX "IX_UserFoods_UserId" ON "UserFoods" ("UserId");

CREATE TABLE "FoodDiaryEntries" (
    "Id" uuid PRIMARY KEY,
    "UserId" character varying(450) NOT NULL REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
    "Date" date NOT NULL,
    "Meal" character varying(20) NOT NULL,
    "Name" character varying(310) NOT NULL,
    "SourceKind" character varying(20) NOT NULL,
    "SourceId" uuid NULL,
    "Quantity" numeric(14,3) NOT NULL CHECK ("Quantity" > 0),
    "Unit" character varying(30) NOT NULL,
    "PerUnit" jsonb NOT NULL,
    CONSTRAINT "CK_FoodDiaryEntries_Meal" CHECK ("Meal" IN ('breakfast', 'lunch', 'dinner', 'snack'))
);
CREATE INDEX "IX_FoodDiaryEntries_UserId_Date" ON "FoodDiaryEntries" ("UserId", "Date");

CREATE TABLE "NutritionGoals" (
    "UserId" character varying(450) PRIMARY KEY REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
    "Values" jsonb NOT NULL
);
