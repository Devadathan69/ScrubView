import re
from dataclasses import dataclass


@dataclass(frozen=True)
class ShowLandmark:
    label: str


@dataclass(frozen=True)
class StepSlices:
    offset: int


@dataclass(frozen=True)
class Orbit:
    degrees: int


@dataclass(frozen=True)
class ApplyWindow:
    label: str


@dataclass(frozen=True)
class Capture:
    note: str


@dataclass(frozen=True)
class OpenNumber:
    number: int


@dataclass(frozen=True)
class Unsupported:
    message: str


SpokenAction = ShowLandmark | StepSlices | Orbit | ApplyWindow | Capture | OpenNumber | Unsupported

NUMBER_WORDS = dict(zip(
    ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"),
    range(1, 11),
    strict=True,
))


def normalize(text: str) -> str:
    return " ".join(text.casefold().replace("-", " ").strip().rstrip(".?!").split())


def parse_command(transcript: str) -> SpokenAction:
    capture = re.fullmatch(
        r"(?:add this view to (?:the )?report|save (?:this|the current) view)"
        r"(?:\s+with\s+(?:the\s+)?note(?:\s+|:\s*)(?P<note>.+))?[.?!]?",
        transcript.strip(),
        re.IGNORECASE,
    )
    if capture:
        return Capture(capture.group("note") or "")

    command = normalize(transcript)
    if match := re.fullmatch(r"(?:show|jump to|find)\s+(.+)", command):
        return ShowLandmark(match[1].removeprefix("the ").removeprefix("target "))
    if match := re.fullmatch(r"(?:go to (?:the )?)?(next|previous|back)(?:\s+([\da-z]+))?\s+slices?", command):
        count = match[2] or "one"
        amount = int(count) if count.isascii() and count.isdecimal() else NUMBER_WORDS.get(count)
        if amount is not None and 1 <= amount <= 100:
            return StepSlices(amount if match[1] == "next" else -amount)
    if match := re.fullmatch(r"rotate\s+(left|right)\s+(\d+)\s*(?:degrees?)?", command):
        direction, angle = match.groups()
        return _rotation(direction, int(angle))
    if match := re.fullmatch(r"rotate\s+(\d+)\s*(?:degrees?\s+)?(left|right)", command):
        angle, direction = match.groups()
        return _rotation(direction, int(angle))
    if match := re.fullmatch(r"use\s+(?:the )?(.+?)\s+window", command):
        return ApplyWindow(match[1])
    if match := re.fullmatch(r"(?:open|restore)\s+(?:saved\s+)?(?:reference|report entry)\s+#?(\d+)", command):
        return OpenNumber(int(match[1]))
    return Unsupported("Try showing Alpha, rotating right 30 degrees, or saving this view.")


def _rotation(direction: str, angle: int) -> Orbit | Unsupported:
    if not 1 <= angle <= 180:
        return Unsupported("Choose a rotation between 1 and 180 degrees.")
    return Orbit(angle if direction == "right" else -angle)
