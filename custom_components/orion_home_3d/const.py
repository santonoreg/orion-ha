"""Orion Home 3D constants."""

DOMAIN = "orion_home_3d"
PANEL_URL = "orion-home-3d"  # panel path: /orion-home-3d
PANEL_ELEMENT = "orion-home-3d-panel"  # panel element in frontend/panel.js
STATIC_URL = "/orion_home_3d_static"  # where HA serves frontend/ from: /orion_home_3d_static/<build>/<file> (serve.py)
STORE_KEY = "orion_home_3d.plan"  # file .storage/orion_home_3d.plan: the plan, its revision, the plan photo's id and placement
STORE_VERSION = 1  # the shape of that file ({plan, rev, photo}); the plan inside names its own format (plan.version, D-121)
# the last plan of each older format, kept when a newer editor first saves the plan in its format: .storage/orion_home_3d.plan.format<N>
STORE_BEFORE_FORMAT_KEY = "orion_home_3d.plan.format{}"
# the home before the plan was started over or replaced (the editor's "Restore previous plan"): .storage/orion_home_3d.previous holds
# its plan and photos' ids and placements, its photo files are .storage/orion_home_3d.previous.photo[.<floor>]
PREVIOUS_KEY = "orion_home_3d.previous"
PREVIOUS_PHOTO_FILE = "orion_home_3d.previous.photo"
PLAN_MAX_BYTES = 5_000_000  # the plan is JSON without photos; anything larger means something is wrong
PHOTO_URL = "/api/orion_home_3d/photo"  # the plan photo itself (the image the rooms are traced over)
PHOTO_FILE = "orion_home_3d.photo"  # file .storage/orion_home_3d.photo
PHOTO_MAX_BYTES = 15_000_000  # HA accepts request bodies up to 16 MB; the editor shrinks big photos before sending
PLACE_MAX_BYTES = 10_000  # photo placement: a few numbers

# Orion Home 3D grew out of Home Twin (github.com/Alex-2t/home-twin, GPL-3.0). The first time it starts with nothing of its own, it
# copies the home kept by that integration (migrate.py): its files are only read, never changed or removed.
LEGACY_STORE_KEY = "home_twin.plan"
LEGACY_PREVIOUS_KEY = "home_twin.previous"
LEGACY_PHOTO_FILE = "home_twin.photo"
LEGACY_PREVIOUS_PHOTO_FILE = "home_twin.previous.photo"
