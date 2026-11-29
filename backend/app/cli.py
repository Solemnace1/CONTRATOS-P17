"""Comandos de operación:  python -m app.cli seed"""

import asyncio
import sys


def main() -> None:
    if (sys.argv[1] if len(sys.argv) > 1 else "") == "seed":
        from seed import main as seed

        asyncio.run(seed())
    else:
        print(__doc__)
        sys.exit(1)


if __name__ == "__main__":
    main()
