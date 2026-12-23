from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Order:
    id: str


class OrderStore(Protocol):
    def save(self, order: Order) -> None: ...
