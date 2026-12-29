import { describe, expect, test } from 'vitest';
import type { CampaignView } from '../src/shared/types.ts';
import { cardOf, viewOf } from '../src/engine/view.ts';
import { note } from '../src/engine/gm-moves.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

describe('vista sin secretos', () => {
  test('un adversario sin retrato propio enseña el dibujo de su ficha', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adversario = g.c.scene.adversaries[0]!;
    const retrato = () => viewOf(g.c, g.pcs, g.ix).scene.adversaries[0]!.portrait;
    g.ix.adversary(adversario.defId)!.art = '/assets/bandido.webp';
    expect(retrato()).toBe('/assets/bandido.webp');
    adversario.portrait = '/assets/capitana.webp';
    expect(retrato()).toBe('/assets/capitana.webp');
  });

  test('viewOf y cardOf ocultan plan, notas secretas, cuentas secretas, PV y Dificultad desconocida', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = g.c.scene.adversaries[0]!;
    adv.hp = 4;
    adv.difficulty = 12;
    adv.known = false;
    g.c.secret = { plan: 'PLAN_SECRETO', summary: 'RESUMEN_SECRETO', summaryUpTo: 2 };
    g.c.journal = [
      {
        id: 'j1',
        kind: 'fact',
        title: 'Nota pública',
        text: 'Visible para todos',
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: 'now',
      },
      {
        id: 'j2',
        kind: 'quest',
        title: 'NOTA_SECRETA',
        text: 'TEXTO_SECRETO',
        state: 'open',
        knownBy: '',
        secret: true,
        portrait: null,
        updatedAt: 'now',
      },
    ];
    g.c.countdowns = [
      {
        id: 'c1',
        name: 'Cuenta pública',
        now: 3,
        start: 3,
        kind: 'manual',
        loop: false,
        effect: 'EFECTO_PUBLICO',
        secret: false,
      },
      {
        id: 'c2',
        name: 'CUENTA_SECRETA',
        now: 2,
        start: 2,
        kind: 'manual',
        loop: false,
        effect: 'EFECTO_SECRETO',
        secret: true,
      },
    ];
    g.c.scene.environmentId = 'forest';

    const view = viewOf(g.c, g.pcs, g.ix);
    const json = JSON.stringify(view);
    expect(json).not.toContain('PLAN_SECRETO');
    expect(json).not.toContain('RESUMEN_SECRETO');
    expect(json).not.toContain('NOTA_SECRETA');
    expect(json).not.toContain('TEXTO_SECRETO');
    expect(json).not.toContain('CUENTA_SECRETA');
    expect(json).not.toContain('EFECTO_SECRETO');
    expect('secret' in view).toBe(false);
    expect('environmentId' in view.scene).toBe(false);
    expect(view.journal.map((entry) => entry.title)).toEqual(['Nota pública']);
    expect(view.countdowns.map((entry) => entry.name)).toEqual(['Cuenta pública']);
    expect('effect' in (view.countdowns[0] as object)).toBe(false);
    expect(view.countdowns[0]!.secret).toBe(false);

    const adversary = view.scene.adversaries[0]!;
    expect('hp' in adversary).toBe(false);
    expect('hpMax' in adversary).toBe(false);
    expect('stress' in adversary).toBe(false);
    expect('difficulty' in adversary).toBe(true);
    expect(adversary.difficulty).toBeNull();
    expect(adversary.health).toBe('fresh');
    expect(adversary.portrait).toBeNull();

    adv.known = true;
    const knownView = viewOf(g.c, g.pcs, g.ix) as CampaignView;
    expect(knownView.scene.adversaries[0]!.difficulty).toBe(12);

    const card = cardOf(g.c, g.pcs, 'owner');
    expect(card.isOwner).toBe(true);
    expect(card.members[0]!.characterName).toBe('Kael');
    expect(JSON.stringify(card)).not.toContain('SECRET');
    expect(cardOf(g.c, g.pcs, 'otro').isOwner).toBe(false);

    note(g, { titulo: 'Secreto del DJ', texto: 'TEXTO_OCULTO', secreto: true, tipo: 'hecho' });
    const view2 = viewOf(g.c, g.pcs, g.ix);
    expect(JSON.stringify(view2)).not.toContain('TEXTO_OCULTO');
    expect(JSON.stringify(view2)).not.toContain('Secreto del DJ');

    g.c.turn.pending = {
      type: 'roll',
      id: 'r1',
      characterId: kael.id,
      kind: 'reaction',
      trait: 'agility',
      difficulty: 15,
      why: 'Esquivar',
      adv: [],
      dis: [],
      mods: [],
      weaponId: null,
      action: null,
      scale: 1,
      targets: [],
      suggested: [],
      helpers: [],
      stakes: { success: 'STAKE_SECRETO', failure: 'FALLO_SECRETO' },
      threat: {
        from: 'Bandido',
        onSave: 'full',
        damage: {
          amount: 13,
          types: ['physical'],
          direct: false,
          roll: { text: '1d6', dice: [], flat: 13, critBonus: 0, total: 13, types: ['physical'] },
        },
        conditions: [{ id: 'restrained', name: 'CONDICION_SECRETA', until: '', from: 'Bandido', scene: true }],
        marks: [{ res: 'hp', amount: 9 }],
        effects: [
          {
            id: 'eff-secreta',
            name: 'EFECTO_SECRETO',
            text: 'TEXTO_EFECTO_SECRETO',
            from: 'Bandido',
            duration: 'scene',
            changes: [],
            when: [],
            stacks: 1,
            vars: {},
          },
        ],
      },
      callId: null,
    };
    g.c.turn.queue = [{ ...g.c.turn.pending, id: 'r2' }];
    const view3 = viewOf(g.c, g.pcs, g.ix);
    const pending3 = view3.turn.pending as unknown as Record<string, unknown>;
    expect('difficulty' in pending3).toBe(false);
    expect('stakes' in pending3).toBe(false);
    const threat3 = pending3.threat as Record<string, unknown>;
    expect(threat3.damage).toBeNull();
    expect(threat3.conditions).toEqual([]);
    expect(threat3.marks).toEqual([]);
    expect(threat3.effects).toEqual([]);
    const queue3 = view3.turn.queue[0] as unknown as Record<string, unknown>;
    expect('difficulty' in queue3).toBe(false);
    expect('stakes' in queue3).toBe(false);
    expect(JSON.stringify(view3)).not.toContain('SECRETO');
    expect(JSON.stringify(view3)).not.toContain('EFECTO');
    expect(JSON.stringify(view3)).not.toContain('CONDICION');
  });
});
