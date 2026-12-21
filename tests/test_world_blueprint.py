import pytest

from stw.fmg.generation import VisualPlan, compile_recipe, offline_draft, visual_blueprint


def plan(text):
    draft = offline_draft(text, 31821)
    draft.visuals = VisualPlan(primary="crystal", secondary="pasture", primary_location="north",
                               roofs="regional", trees="regional", atmosphere="regional", water="regional",
                               adaptation="")
    controls, _ = compile_recipe(draft, text)
    world = visual_blueprint(draft, text, controls)
    assert 15 <= controls["equator"] <= 40 and -40 <= controls["pole"] <= 10
    return world


@pytest.mark.parametrize("text, region", [
    ("Frosty glaciers and snow", "winter"), ("Golden dunes", "dunes"),
    ("Tropical archipelago", "lagoon"), ("Basalt and lava rivers", "basalt"),
    ("Cursed ruins", "haunted"), ("Crystal spires", "crystal"), ("Medieval farmland", "pasture"),
])
def test_named_environment_wins_over_unrelated_model_region(text, region):
    world = plan(text)
    assert world["primary"] == world["secondary"] == region
    assert world["axis"] == "uniform"


def test_direction_over_multiple_regions():
    world = plan("A frozen north and volcanic south")
    assert (world["primary"], world["secondary"], world["axis"]) == ("winter", "basalt", "north")
    assert plan("A western desert and eastern ice")["axis"] == "east"


def test_adaptations_and_player_materials():
    result = plan("Floating cities and flying trains over a desert with flat roofs and violet water")
    assert len(result["notes"]) == 2
    assert result["water"] == "violet" and result["roofs"] == "flat"
    assert plan("lava rivers")["water"] == "red"
