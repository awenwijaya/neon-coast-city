"""Neon Coast City - photographs /Game/Maps/Bali through its Shot_* cameras, in the
running game but without a window. Pictures: <project>/Saved/Shots
     ue cmd <project.uproject> /Game/Maps/Bali -game -RenderOffscreen -unattended \\
        -ResX=1600 -ResY=900 -ExecCmds="py <path>/tools/unreal/shot.py"
The log ends with "NEON DONE"."""
import unreal, os

OUT = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), 'Saved', 'Shots')
WAIT, S = 300, {'n': -60, 'i': 0}         # frames for shaders, Lumen and exposure to settle
live = lambda c: [o for o in unreal.ObjectIterator(c) if o.get_world() and 'Default__' not in o.get_name()]


def tick(dt):
    try:
        S['n'] += 1
        if S['n'] < 0:
            return
        if 'pc' not in S:
            S['pc'] = live(unreal.PlayerController)[0]
            S['cams'] = sorted((c for c in live(unreal.CameraActor) if len(c.tags)), key=lambda c: str(c.tags[0]))
            unreal.log('NEON cameras %d' % len(S['cams']))
        cmd = lambda t: unreal.SystemLibrary.execute_console_command(S['pc'], t)
        k = S['n'] % (WAIT + 60)
        if k == 0:
            if S['i'] == len(S['cams']):
                unreal.log('NEON DONE')
                unreal.unregister_slate_post_tick_callback(S['h'])
                cmd('quit')
                return
            cmd('DisableAllScreenMessages')
            for p in live(unreal.DefaultPawn):          # the player's stand-in ball
                p.set_actor_hidden_in_game(True)
            S['pc'].set_view_target_with_blend(S['cams'][S['i']], 0.0)
        elif k == WAIT:
            nm = str(S['cams'][S['i']].tags[0])
            cmd('HighResShot 1600x900 filename="%s/%s.png"' % (OUT, nm))
            unreal.log('NEON shot ' + nm)
            S['i'] += 1
    except Exception as e:
        unreal.log_error('NEON failed: %r' % e)
        unreal.unregister_slate_post_tick_callback(S['h'])
        unreal.SystemLibrary.quit_editor()


S['h'] = unreal.register_slate_post_tick_callback(tick)
