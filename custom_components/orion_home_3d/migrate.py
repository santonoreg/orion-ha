"""The home drawn in Home Twin, copied the first time Orion Home 3D starts with nothing of its own.

Home Twin's files in .storage are read and left as they are, so both integrations can run side by side and going back loses nothing.
After the copy the two homes are separate: an edit in one is not seen in the other. The plan is written last: a copy that was cut
short leaves no plan of ours, and the next start makes it again.
"""

from __future__ import annotations

import logging
from pathlib import Path
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import (
    LEGACY_PHOTO_FILE,
    LEGACY_PREVIOUS_KEY,
    LEGACY_PREVIOUS_PHOTO_FILE,
    LEGACY_STORE_KEY,
    PHOTO_FILE,
    PREVIOUS_KEY,
    PREVIOUS_PHOTO_FILE,
    STORE_VERSION,
)

_LOGGER = logging.getLogger(__name__)

# a floor's photo is the first floor's name with ".<floor id>" after it (__init__.py, STOREY_ID)
FLOOR_SUFFIX = re.compile(r"^(\.s[a-z0-9]{1,12})?$")


def _copy_photos(folder: Path, source: str, target: str) -> int:
    """Copies the photo files under the source name to the target name; how many there were."""
    copied = 0
    for path in folder.glob(source + "*"):
        suffix = path.name[len(source) :]
        if not FLOOR_SUFFIX.match(suffix):
            continue
        (folder / (target + suffix)).write_bytes(path.read_bytes())
        copied += 1
    return copied


async def async_copy_legacy(hass: HomeAssistant, store: Store[dict[str, Any]]) -> dict[str, Any] | None:
    """Home Twin's plan, photos and previous home copied to ours; the data copied, or None when there is no plan to copy."""
    legacy: Store[dict[str, Any]] = Store(hass, STORE_VERSION, LEGACY_STORE_KEY)
    data = await legacy.async_load()
    if not data or not isinstance(data.get("plan"), dict):
        return None
    folder = Path(hass.config.path(".storage"))
    photos = await hass.async_add_executor_job(_copy_photos, folder, LEGACY_PHOTO_FILE, PHOTO_FILE)
    previous = await Store(hass, STORE_VERSION, LEGACY_PREVIOUS_KEY).async_load()
    if previous:
        await hass.async_add_executor_job(_copy_photos, folder, LEGACY_PREVIOUS_PHOTO_FILE, PREVIOUS_PHOTO_FILE)
        await Store(hass, STORE_VERSION, PREVIOUS_KEY).async_save(previous)
    await store.async_save(data)
    _LOGGER.info("Copied the home from Home Twin: revision %s, %s photo(s)", data.get("rev"), photos)
    return data
