import os

import pytest

pytestmark = pytest.mark.api


def total(prices):
    return sum(prices)


@pytest.mark.smoke
def test_total():
    assert total([10, 15]) == 25


@pytest.mark.regression
@pytest.mark.parametrize("prices, expected", [([1, 2], 3), ([], 0)])
def test_total_parametrized(prices, expected):
    assert total(prices) == expected


@pytest.mark.smoke
class TestCart:
    pytestmark = pytest.mark.cart

    def test_add_item(self):
        assert total([5]) == 5

    @pytest.mark.regression
    def test_remove_item(self):
        assert total([5, -5]) == 0


@pytest.mark.regression
def test_rejects_negative_prices():
    # Intentional failure: Qualnexa must report FAILED with results.
    assert total([-1]) >= 0


@pytest.mark.env
def test_environment_is_passed():
    # Qualnexa passes the plan's environment as QUALNEXA_ENVIRONMENT;
    # run this test from Qualnexa with the environment "qa".
    environment = os.environ.get("QUALNEXA_ENVIRONMENT")
    if environment is None:
        pytest.skip("run from Qualnexa with an environment")
    assert environment == "qa"
