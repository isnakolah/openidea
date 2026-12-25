from fastapi import FastAPI

from app.routers import dishes

app = FastAPI()
app.include_router(dishes.router, prefix="/v1")


@app.get("/health")
def health():
    return "ok"
