#!/usr/bin/env python3
import importlib.util
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
RED_EXIT = 101


def load(path: Path) -> unittest.TestSuite:
    name = path.stem.replace("-", "_")
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return unittest.defaultTestLoader.loadTestsFromModule(module)


def main() -> int:
    files = sorted({*SCRIPTS.glob("test-*.py"), *SCRIPTS.glob("test_*.py")})
    result = unittest.TextTestRunner(stream=sys.stdout).run(unittest.TestSuite(map(load, files)))
    failed = sorted({test.id().split()[0] for test, _ in result.failures + result.errors})
    for name in failed:
        print(f"test {name} ... FAILED")
    skipped = len(result.skipped)
    passed = max(result.testsRun - len(failed) - skipped, 0)
    red = not result.wasSuccessful()
    verdict = "FAILED" if red else "ok"
    print(f"test result: {verdict}. {passed} passed; {len(failed)} failed; {skipped} ignored")
    return RED_EXIT if red else 0


if __name__ == "__main__":
    sys.exit(main())
