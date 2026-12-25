import os

import httpx
from fastapi import APIRouter

router = APIRouter(prefix="/dishes")
ORDERS = os.getenv("ORDERS_URL", "http://orders.example.org")


@router.get("/{dish_id}")
async def dish(dish_id: int):
    """Asks httpx.get("/never")."""
    async with httpx.AsyncClient(base_url=ORDERS) as client:
        await client.get(f"/orders/{dish_id}")
        await client.request("PATCH", "/orders/%s" % dish_id)
    httpx.post("{}/orders".format(ORDERS))


@router.api_route("/{dish_id}", methods=["PUT", "PATCH"])
def change(dish_id: int):
    return dish_id
