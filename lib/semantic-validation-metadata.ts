import { normalizeFunctionLookupName } from "@/lib/function-names";

export type SemanticConstraintDescriptor =
    | {
          kind: "allowedLiterals";
          argumentIndex: number;
          values: readonly string[];
      }
    | {
          kind: "variadicPairs";
          argumentIndex: number;
          minimumPairs: number;
          listName: string;
          keyMatchesArgument: number;
      }
    | {
          kind: "listElements";
          argumentIndex: number;
          elementType: string;
      }
    | {
          kind: "allowedNumbers";
          argumentIndex: number;
          values: readonly number[];
      }
    | {
          kind: "numberRange";
          argumentIndex: number;
          minimum?: number;
          maximum?: number;
      };

export type RegisteredSemanticConstraint = SemanticConstraintDescriptor & {
    functionName: string;
};

const ARMOR_SLOTS = ["Helmet", "Chestplate", "Leggings", "Boots"] as const;
const BOMB_SORT_ORDERS = ["NEWEST", "OLDEST"] as const;
const WYNNCRAFT_SHADERS = [
    "BLINK",
    "FADE",
    "FADE_2",
    "GRADIENT",
    "GRADIENT_2",
    "ITALIC",
    "ITALIC_2",
    "RAINBOW",
    "SHINE",
    "WARP",
] as const;
const BACKGROUND_EDGE_STYLES = ["NONE", "PILL", "BOX", "FLAG", "RIBBON"] as const;
const SPELL_DIRECTIONS = ["RLR", "RRR", "RLL", "RRL", "LRL", "LLL", "LRR", "LLR"] as const;
const SPELL_CLASSES = [
    "Mage",
    "Dark Wizard",
    "Archer",
    "Hunter",
    "Warrior",
    "Knight",
    "Assassin",
    "Ninja",
    "Shaman",
    "Skyseer",
] as const;
const PROFESSIONS = [
    "Woodcutting",
    "Mining",
    "Fishing",
    "Farming",
    "Alchemism",
    "Armouring",
    "Cooking",
    "Jeweling",
    "Scribing",
    "Tailoring",
    "Weaponsmithing",
    "Woodworking",
] as const;
const MOUNT_TYPES = ["first", "horse", "wyvern", "adasaur"] as const;
const MOUNT_STATS = [
    "acceleration",
    "altitude",
    "jumpHeight",
    "energy",
    "handling",
    "boost",
    "speed",
    "toughness",
    "training",
] as const;
const LOOTRUN_BEACON_COLORS = [
    "GREEN",
    "YELLOW",
    "BLUE",
    "PURPLE",
    "GRAY",
    "ORANGE",
    "RED",
    "DARK_GRAY",
    "WHITE",
    "AQUA",
    "PINK",
    "CRIMSON",
    "RAINBOW",
] as const;
const ACCESSORY_SLOTS = ["Ring_1", "Ring_2", "Bracelet", "Necklace"] as const;
const DEBUFF_NAMES = [
    "Bleeding",
    "Blindness",
    "Burning",
    "Confused",
    "Contaminated",
    "Crystallized",
    "Curse",
    "Discombobulated",
    "Enkindled",
    "Freezing",
    "Marked",
    "Poison",
    "Provoked",
    "Resistance",
    "Slowness",
    "Trick",
    "Twilight",
    "Weakness",
    "Whipped",
    "Wind Prison",
] as const;

const descriptorsByFunction = new Map<string, readonly SemanticConstraintDescriptor[]>();

function register(functionNames: readonly string[], ...constraints: SemanticConstraintDescriptor[]) {
    for (const name of functionNames) {
        descriptorsByFunction.set(name, constraints);
    }
}

function allowedLiterals(argumentIndex: number, values: readonly string[]): SemanticConstraintDescriptor {
    return { kind: "allowedLiterals", argumentIndex, values: Object.freeze([...values]) };
}

function listElements(elementType: string): SemanticConstraintDescriptor {
    return { kind: "listElements", argumentIndex: 0, elementType };
}

function allowedNumbers(argumentIndex: number, values: readonly number[]): SemanticConstraintDescriptor {
    return { kind: "allowedNumbers", argumentIndex, values: Object.freeze([...values]) };
}

function numberRange(argumentIndex: number, minimum?: number, maximum?: number): SemanticConstraintDescriptor {
    if (minimum === undefined && maximum === undefined) {
        throw new Error("A numeric range requires at least one bound.");
    }
    return { kind: "numberRange", argumentIndex, minimum, maximum };
}

register(["accessory_durability", "equipped_accessory_name"], allowedLiterals(0, ACCESSORY_SLOTS));
register(["armor_durability", "equipped_armor_name"], allowedLiterals(0, ARMOR_SLOTS));
register(
    [
        "bomb_end_time",
        "bomb_formatted_string",
        "bomb_length",
        "bomb_owner",
        "bomb_remaining_time",
        "bomb_start_time",
        "bomb_type",
        "bomb_world",
    ],
    allowedLiterals(2, BOMB_SORT_ORDERS),
);
register(["debuffs_in_radius_value"], allowedLiterals(1, DEBUFF_NAMES));
register(["targeted_mob_debuff_value"], allowedLiterals(3, DEBUFF_NAMES));
register(
    [
        "lootrun_beacon_count",
        "lootrun_beacon_vibrant",
        "lootrun_task_location",
        "lootrun_task_name",
        "lootrun_task_type",
    ],
    allowedLiterals(0, LOOTRUN_BEACON_COLORS),
);
register(["mount_name", "mount_potential"], allowedLiterals(0, MOUNT_TYPES));
register(
    [
        "profession_level",
        "profession_percentage",
        "profession_xp",
        "profession_xp_per_minute",
        "profession_xp_per_minute_raw",
    ],
    allowedLiterals(0, PROFESSIONS),
);
register(["wynncraft_shader"], allowedLiterals(0, WYNNCRAFT_SHADERS));
register(["add", "max", "min", "multiply"], listElements("Number"));
register(["and", "or"], listElements("Boolean"));
register(["concat"], listElements("String"));
register(["concat_styled_text"], listElements("StyledText"));
register(["chests_opened_this_session"], allowedNumbers(0, [1, 2, 3, 4]));
register(["gradient_shader"], allowedNumbers(0, [1, 2]));
register(["brightness_shift", "hue_shift", "saturation_shift"], numberRange(1, -1, 1));
register(["mirror_image_clone", "ophanim_orb"], numberRange(0, 0));

register(["spell_name_from_direction"], allowedLiterals(0, SPELL_DIRECTIONS), allowedLiterals(1, SPELL_CLASSES));
register(["spell_name_from_number"], allowedNumbers(0, [1, 2, 3, 4]), allowedLiterals(1, SPELL_CLASSES));
register(["capped_mount_stat"], allowedLiterals(0, MOUNT_TYPES), allowedLiterals(1, MOUNT_STATS));
register(["from_rgb"], numberRange(0, 0, 255), numberRange(1, 0, 255), numberRange(2, 0, 255));
register(["from_rgb_percent"], numberRange(0, 0, 1), numberRange(1, 0, 1), numberRange(2, 0, 1));
register(
    ["to_background_text"],
    allowedLiterals(3, BACKGROUND_EDGE_STYLES),
    allowedLiterals(4, BACKGROUND_EDGE_STYLES),
);
register(["switch_case"], {
    kind: "variadicPairs",
    argumentIndex: 2,
    minimumPairs: 1,
    listName: "cases",
    keyMatchesArgument: 0,
});

export const semanticConstraintsByFunction: ReadonlyMap<string, readonly SemanticConstraintDescriptor[]> =
    descriptorsByFunction;

export function hasSemanticArgumentValidation(functionName: string, argumentIndex: number) {
    const descriptors = descriptorsByFunction.get(normalizeFunctionLookupName(functionName));
    return descriptors?.some((descriptor) => descriptor.argumentIndex === argumentIndex) ?? false;
}

export function getSemanticValidationDescriptors(): readonly RegisteredSemanticConstraint[] {
    return Object.freeze(
        Array.from(descriptorsByFunction, ([functionName, descriptors]) =>
            descriptors.map((descriptor) => ({ functionName, ...descriptor })),
        ).flat(),
    );
}
