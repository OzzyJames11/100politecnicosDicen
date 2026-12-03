from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    mongo_url: str = "mongodb://politecnicos-db:27017"
    mongo_db: str = "politecnicos"
    game_pin: str = "1234"


settings = Settings()
