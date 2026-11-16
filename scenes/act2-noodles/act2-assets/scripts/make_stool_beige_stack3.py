from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import build
build('S02_STACK3')
