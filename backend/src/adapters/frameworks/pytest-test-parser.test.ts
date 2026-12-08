import assert from "node:assert/strict";

import {
  test,
} from "node:test";

import {
  parsePytestFile,
} from "./pytest-test-parser.js";

const source = `import pytest

pytestmark = [
    pytest.mark.api,
]


@pytest.mark.smoke
def test_login():
    assert True


@pytest.mark.parametrize("value", [1, 2])
@pytest.mark.regression
def test_values(value):
    def helper():
        pass
    assert value


def not_a_test():
    pass


@pytest.mark.smoke
class TestCart:
    pytestmark = pytest.mark.cart

    def test_add(self):
        assert True

    @pytest.mark.slow
    async def test_remove(self):
        assert True

    def helper(self):
        pass


class Helper:
    def test_ignored(self):
        pass


def test_last():
    assert False
`;

test("finds module and class tests with node ids, lines and markers", () => {
  const tests = parsePytestFile(source, "tests/test_cart.py");

  assert.deepEqual(
    tests.map((item) => [item.id, item.line, item.labels]),
    [
      ["tests/test_cart.py::test_login", 9, ["@api", "@smoke"]],
      ["tests/test_cart.py::test_values", 15, ["@api", "@regression"]],
      ["tests/test_cart.py::TestCart::test_add", 29, ["@api", "@smoke", "@cart"]],
      ["tests/test_cart.py::TestCart::test_remove", 33, ["@api", "@smoke", "@cart", "@slow"]],
      ["tests/test_cart.py::test_last", 45, ["@api"]],
    ],
  );

  assert.equal(tests[2]?.name, "TestCart.test_add");
  assert.ok(tests.every((item) => item.path === "tests/test_cart.py"));
});

test("configuration markers are not labels", () => {
  const [only] = parsePytestFile(
    "import pytest\n\n@pytest.mark.skipif(True, reason='x')\n@pytest.mark.xfail\n@pytest.mark.usefixtures('db')\ndef test_x():\n    pass\n",
    "test_x.py",
  );
  assert.deepEqual(only?.labels, []);
});
