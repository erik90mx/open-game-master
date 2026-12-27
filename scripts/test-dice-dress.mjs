// Each die in a throw can wear its own look: the extras load by their own
// names, the player's own look is restored after every die, and a box from
// another library version keeps the player's look untouched.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { DEFAULT_DICE_LOOK, diceLookKey, diceLookTheme } = await import("../src/lib/dice/dice-look.ts");
const { dressDice } = await import("../src/lib/dice/dice-dress.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const enemy = { ...DEFAULT_DICE_LOOK, face: "#123456" };
const treasure = { ...DEFAULT_DICE_LOOK, face: "#654321" };

function fakeBox() {
  const player = { name: "player" };
  const events = [];
  const made = [];
  const originalCreate = (...args) => {
    events.push(["create", ...args]);
    return { args };
  };
  const box = {
    colorData: player,
    DiceColors: {
      async makeColorSet(theme) {
        made.push(theme);
        return { name: theme.name, theme };
      },
    },
    DiceFactory: {
      create: originalCreate,
      applyColorSet(set) {
        events.push(["apply", set]);
      },
    },
  };
  return { box, player, events, made, originalCreate };
}

await test("each die takes its own look and the player's look comes back after it", async () => {
  const { box, player, events, made, originalCreate } = fakeBox();
  const undo = await dressDice(box, [enemy, null, treasure]);

  assert.equal(made.length, 2, "only the extra looks load a colour set");
  assert.ok(made.some((theme) => theme.name === diceLookKey(enemy)));
  assert.ok(made.some((theme) => theme.name === diceLookKey(treasure)));
  assert.notEqual(diceLookKey(enemy), diceLookKey(treasure), "different looks need different cache names");

  const setFor = (look) => ({ name: diceLookKey(look), theme: diceLookTheme(look).theme_customColorset });
  assert.deepEqual(box.DiceFactory.create("d20", player), { args: ["d20", player] });
  box.DiceFactory.create("d6", player);
  box.DiceFactory.create("d12", player);
  assert.deepEqual(events, [
    ["apply", setFor(enemy)],
    ["create", "d20", player],
    ["apply", player],
    ["apply", player],
    ["create", "d6", player],
    ["apply", player],
    ["apply", setFor(treasure)],
    ["create", "d12", player],
    ["apply", player],
  ]);

  undo();
  assert.equal(box.DiceFactory.create, originalCreate, "undo restores the original create");
  events.length = 0;
  box.DiceFactory.create("d20", player);
  assert.deepEqual(events, [["create", "d20", player]], "the restored create leaves the player's look alone");
});

await test("a box missing any member keeps the player's look", async () => {
  const player = { name: "player" };
  const applyColorSet = () => {
    throw new Error("applyColorSet must not run");
  };
  const create = () => {
    throw new Error("create must not be wrapped");
  };
  const makeColorSet = async () => {
    throw new Error("makeColorSet must not run");
  };
  const cases = [
    ["no box", null],
    ["no DiceColors", { colorData: player, DiceFactory: { applyColorSet, create } }],
    ["no makeColorSet", { colorData: player, DiceColors: {}, DiceFactory: { applyColorSet, create } }],
    ["no DiceFactory", { colorData: player, DiceColors: { makeColorSet } }],
    ["no applyColorSet", { colorData: player, DiceColors: { makeColorSet }, DiceFactory: { create } }],
    ["no create", { colorData: player, DiceColors: { makeColorSet }, DiceFactory: { applyColorSet } }],
    ["no colorData", { DiceColors: { makeColorSet }, DiceFactory: { applyColorSet, create } }],
  ];
  for (const [name, box] of cases) {
    const undo = await dressDice(box, [enemy]);
    assert.equal(typeof undo, "function", `${name}: returns an undo`);
    undo();
    if (box?.DiceFactory && "create" in box.DiceFactory) {
      assert.equal(box.DiceFactory.create, create, `${name}: create is untouched`);
    }
  }
});

console.log(`${passed} dice-dress tests passed`);
