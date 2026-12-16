import sqlalchemy

from gate_arch.domain.order import Order


class SqlOrderStore:
    def __init__(self, engine: sqlalchemy.Engine) -> None:
        self._engine = engine

    def save(self, order: Order) -> None:
        del order
