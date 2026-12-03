from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from .config import settings

_client = AsyncMongoClient(settings.mongo_url)


def get_db() -> AsyncDatabase:
    return _client[settings.mongo_db]
