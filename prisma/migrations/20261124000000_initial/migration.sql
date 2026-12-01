BEGIN;

CREATE TYPE "Role" AS ENUM ('user', 'admin');
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'PREPARING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "User" (
    "id" SERIAL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL UNIQUE,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'user'
);

CREATE TABLE "Category" (
    "id" SERIAL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE "Dish" (
    "id" SERIAL PRIMARY KEY,
    "categoryId" INTEGER NOT NULL REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "price" DECIMAL(10, 2) NOT NULL CHECK ("price" > 0),
    "isAvailable" BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE "RestaurantTable" (
    "id" SERIAL PRIMARY KEY,
    "number" INTEGER NOT NULL UNIQUE CHECK ("number" > 0),
    "seats" INTEGER NOT NULL CHECK ("seats" > 0)
);

CREATE TABLE "Order" (
    "id" SERIAL PRIMARY KEY,
    "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "tableId" INTEGER NOT NULL REFERENCES "RestaurantTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "status" "OrderStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "OrderItem" (
    "id" SERIAL PRIMARY KEY,
    "orderId" INTEGER NOT NULL REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "dishId" INTEGER NOT NULL REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
    "unitPrice" DECIMAL(10, 2) NOT NULL CHECK ("unitPrice" > 0),
    UNIQUE ("orderId", "dishId")
);

CREATE INDEX "Dish_categoryId_idx" ON "Dish"("categoryId");
CREATE INDEX "Order_userId_idx" ON "Order"("userId");
CREATE INDEX "Order_tableId_idx" ON "Order"("tableId");
CREATE INDEX "OrderItem_dishId_idx" ON "OrderItem"("dishId");

COMMIT;
