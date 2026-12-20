import sys

from dotenv import load_dotenv

from .cli import main

load_dotenv()  # keys from a local .env file; real environment variables win
sys.exit(main())
