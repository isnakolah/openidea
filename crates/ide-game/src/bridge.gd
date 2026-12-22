extends SceneTree
# OpenIDEA's side inside a debug run of the game. It is the run's main loop, so the project's own
# files stay as they are, and it speaks only over the debugger connection this run was started
# with. Every message carries the run's secret; a release build never contains it.

const NAME := "openidea"
const SMALL := 480
const RECORD_MS := 250
const KEEP_MS := 60000
const MAX_NODES := 4000
const MAX_INPUTS := 50000

## Runs before the game's own nodes, also while the game has paused itself.
class Helper extends Node:
	var bridge
	func _physics_process(_delta: float) -> void:
		bridge._tick()
	func _input(event: InputEvent) -> void:
		bridge._saw(event)

var options := {}
var secret := ""
var scene_path := ""
var helper: Helper
var small: SubViewport

## Ticks the game has finished since its scene started.
var ticks := 0
var frames := 0
var frame_times := PackedFloat32Array()
var last_frame_us := 0

## Names of nodes that Godot named itself, by the order they came in: the same in every run.
var births := {}
var birth_counts := {}
var gone := {}
var csharp_names := {}

var inputs: Array = []
var held := {}
var plan := {}
var recording := {}
var flight: Array = []
var moments: Array = []
var moment_every := 1000
var last_flight := 0
var last_moment := 0
var flight_wait := 0
var signals: Array = []


func _initialize() -> void:
	options = _given(JSON.parse_string(OS.get_environment("OPENIDEA_GAME")))
	OS.unset_environment("OPENIDEA_GAME")
	secret = options.secret
	if not OS.is_debug_build() or not EngineDebugger.is_active():
		push_error("OpenIDEA's bridge only works in a debug run started by the IDE")
		quit(1)
		return
	# An embedded window has no size before the first message about it, which comes a tick later.
	var size: Array = options.get("size", [])
	if size.size() == 2 and DisplayServer.get_name() != "headless":
		root.size = Vector2i(size[0], size[1])
	EngineDebugger.register_message_capture(NAME, _capture)
	node_added.connect(_node_added)
	node_removed.connect(_node_removed)
	helper = Helper.new()
	helper.name = "OpenIDEA"
	helper.bridge = self
	helper.process_mode = Node.PROCESS_MODE_ALWAYS
	helper.process_physics_priority = -1000000
	root.add_child(helper, false, Node.INTERNAL_MODE_BACK)
	scene_path = options.get("scene", "")
	if scene_path == "":
		scene_path = str(ProjectSettings.get_setting("application/run/main_scene", ""))
	_start_scene(options.get("seed"))
	var given := (get_script() as Script).resource_path.get_base_dir().path_join("play.json")
	if FileAccess.file_exists(given):
		var play: Dictionary = _given(JSON.parse_string(FileAccess.get_file_as_string(given)))
		if play.has("record"):
			_record(play.record)
		_play_all(play)
	_send("hello", [JSON.stringify(_about())])


## What was given: `null` counts as left out.
func _given(args) -> Dictionary:
	var out := {}
	if args is Dictionary:
		for key in args:
			if args[key] != null:
				out[key] = args[key]
	return out


func _process(delta: float) -> bool:
	frames += 1
	var now := Time.get_ticks_usec()
	if last_frame_us > 0:
		frame_times.append((now - last_frame_us) / 1000.0)
		if frame_times.size() > 1200:
			frame_times = frame_times.slice(600)
	last_frame_us = now
	if options.get("flight", false):
		_fly(delta)
	return false


func _send(name: String, args: Array) -> void:
	EngineDebugger.send_message(NAME + ":" + name, [secret] + args)


func _about() -> Dictionary:
	return {
		"engine": Engine.get_version_info().string,
		"ticksPerSecond": Engine.physics_ticks_per_second,
		"pictures": DisplayServer.get_name() != "headless",
		"scene": scene_path,
		"size": [root.size.x, root.size.y],
		"mainLoop": str(ProjectSettings.get_setting("application/run/main_loop_type", "SceneTree")),
	}


# --- Calls -----------------------------------------------------------------------------------

func _capture(message: String, data: Array) -> bool:
	if message != "call":
		return false
	if data.size() != 4 or data[0] != secret:
		push_error("OpenIDEA's bridge refused a message without this run's secret")
		return true
	_answer(data[1], data[2], _given(JSON.parse_string(data[3])))
	return true


func _answer(id: int, method: String, args: Dictionary) -> void:
	var out = await _call(method, args)
	if out is Dictionary and out.has("$picture"):
		var picture: PackedByteArray = out["$picture"]
		out.erase("$picture")
		_send("answer", [id, JSON.stringify(out, "", false, true), picture])
	elif out is Dictionary and out.has("$error"):
		_send("answer", [id, JSON.stringify(out)])
	else:
		_send("answer", [id, JSON.stringify({"value": out}, "", false, true)])


func _call(method: String, args: Dictionary):
	match method:
		"about": return _about()
		"tree": return _tree(args)
		"node": return _node(args)
		"set": return _set_value(args)
		"call": return await _call_node(args)
		"eval": return await _eval(args)
		"signal": return _watch(args)
		"signals": return _take_signals()
		"ray": return _ray(args)
		"pick": return _pick(args)
		"perf": return _perf()
		"time": return _time(args)
		"play": return await _play(args)
		"inject":
			for e in args.events:
				_inject(e)
			return true
		"wait": return await _wait(args)
		"shot": return await _shot(args)
		"scene": return await _open_scene(args)
		"record": return _record(args)
		"inputs": return inputs.filter(func(i): return i.at >= args.get("from", 0))
		"moment": return _state()
		"restore": return await _restore(args)
		"flight": return _flight()
		"flightFrame": return _flight_frame(args)
	return _error("The bridge has no method " + method)


func _error(text: String) -> Dictionary:
	return {"$error": text}


func _find(path: String) -> Node:
	if path == "" or path == ".":
		return current_scene
	if path.begins_with("/root"):
		return root.get_node_or_null(path.trim_prefix("/root").trim_prefix("/")) if path != "/root" else root
	if current_scene == null:
		return null
	if path == String(current_scene.name):
		return current_scene
	var node := current_scene.get_node_or_null(path)
	if node == null:
		node = current_scene.get_node_or_null(path.trim_prefix(String(current_scene.name) + "/"))
	if node == null:
		node = current_scene.find_child(path, true, false)
	return node


func _no_node(path: String) -> Dictionary:
	return _error("There is no node \"%s\" in the running scene" % path)


func _path(node: Node) -> String:
	if current_scene != null and (node == current_scene or current_scene.is_ancestor_of(node)):
		return "." if node == current_scene else String(current_scene.get_path_to(node))
	return String(node.get_path())


# --- Reading and changing the game -------------------------------------------------------------

func _tree(args: Dictionary):
	var start := root if args.get("path", "") == "/root" else _find(args.get("path", ""))
	if start == null:
		return _no_node(args.get("path", ""))
	var group: String = args.get("group", "")
	var out := []
	var left := [int(args.get("limit", 300))]
	if group != "":
		for node in get_nodes_in_group(group):
			out.append(_line(node))
		return {"group": group, "nodes": out}
	_walk(start, 0, int(args.get("depth", 6)), out, left)
	return {"scene": scene_path, "nodes": out, "cut": left[0] <= 0}


func _walk(node: Node, level: int, depth: int, out: Array, left: Array) -> void:
	if left[0] <= 0 or node == helper:
		return
	left[0] -= 1
	var line := _line(node)
	line["level"] = level
	out.append(line)
	if level >= depth:
		if node.get_child_count() > 0:
			line["more"] = node.get_child_count()
		return
	for child in node.get_children():
		_walk(child, level + 1, depth, out, left)


func _line(node: Node) -> Dictionary:
	var line := {"path": _path(node), "type": node.get_class()}
	if node.get_script() != null:
		line["script"] = node.get_script().resource_path
	var groups := node.get_groups().filter(func(g): return not String(g).begins_with("_"))
	if not groups.is_empty():
		line["groups"] = groups
	if (node is CanvasItem or node is Node3D) and not node.is_visible_in_tree():
		line["hidden"] = true
	return line


func _node(args: Dictionary):
	var node := _find(args.get("path", ""))
	if node == null:
		return _no_node(args.get("path", ""))
	var only: Array = args.get("properties", [])
	if not only.is_empty():
		var some := {}
		for name in only:
			some[name] = _json(node.get(name)) if _has(node, name) else null
		return {"path": _path(node), "properties": some}
	var out := _line(node)
	var properties := {}
	for p in node.get_property_list():
		if p.usage & PROPERTY_USAGE_EDITOR and not p.usage & (PROPERTY_USAGE_CATEGORY | PROPERTY_USAGE_GROUP | PROPERTY_USAGE_SUBGROUP):
			var value = node.get(p.name)
			if value != ClassDB.class_get_property_default_value(node.get_class(), p.name):
				properties[p.name] = _json(value)
	out["properties"] = properties
	var own := {}
	for name in _script_names(node):
		own[name] = _json(node.get(name))
	out["script_values"] = own
	var connected := []
	for s in node.get_signal_list():
		for c in node.get_signal_connection_list(s.name):
			var target = c.callable.get_object()
			if target != self:
				connected.append("%s -> %s.%s" % [s.name, _path(target) if target is Node and target.is_inside_tree() else str(target), c.callable.get_method()])
	out["connections"] = connected
	if node.get_script() != null:
		out["script_signals"] = node.get_script().get_script_signal_list().map(func(s): return s.name)
		out["methods"] = node.get_script().get_script_method_list().map(func(m): return m.name)
	var physics := _physics(node)
	if not physics.is_empty():
		out["physics"] = physics
	return out


func _physics(node: Node) -> Dictionary:
	var out := {}
	if node is CharacterBody3D or node is CharacterBody2D:
		out = {"velocity": _json(node.velocity), "on_floor": node.is_on_floor(), "on_wall": node.is_on_wall(), "on_ceiling": node.is_on_ceiling()}
		var hits := []
		for i in node.get_slide_collision_count():
			var other = node.get_slide_collision(i).get_collider()
			if other is Node:
				hits.append(_path(other))
		out["touching"] = hits
	elif node is RigidBody3D or node is RigidBody2D:
		out = {"velocity": _json(node.linear_velocity), "spin": _json(node.angular_velocity), "sleeping": node.sleeping,
			"touching": node.get_colliding_bodies().map(_path)}
	elif node is Area3D or node is Area2D:
		out = {"bodies": node.get_overlapping_bodies().map(_path), "areas": node.get_overlapping_areas().map(_path)}
	if node is CollisionObject3D or node is CollisionObject2D:
		out["layer"] = node.collision_layer
		out["mask"] = node.collision_mask
	return out


func _has(object: Object, name: String) -> bool:
	return name in object


## Values of the node's own script. C# does not list its fields, but answers them by name.
func _script_names(object: Object) -> Array:
	var script: Script = object.get_script()
	if script == null:
		return []
	if script.get_class() != "CSharpScript":
		return object.get_property_list().filter(func(p): return p.usage & PROPERTY_USAGE_SCRIPT_VARIABLE).map(func(p): return p.name)
	if not csharp_names.has(script.resource_path):
		var found := {}
		var text := FileAccess.get_file_as_string(script.resource_path)
		var declared := RegEx.create_from_string("(?m)^\\s*(?:\\[[^\\]]*\\]\\s*)*(?:(?:public|private|protected|internal|static|readonly|required|override|virtual|new)\\s+)+[\\w<>\\[\\],.?]+(?:\\s*<[^;={(]*>)?\\s+(@?\\w+)\\s*(?:;|=|\\{)")
		for hit in declared.search_all(text):
			found[hit.get_string(1).trim_prefix("@")] = true
		csharp_names[script.resource_path] = found.keys()
	return csharp_names[script.resource_path].filter(func(name): return name in object)


func _set_value(args: Dictionary):
	var node := _find(args.get("path", ""))
	if node == null:
		return _no_node(args.get("path", ""))
	var name: String = args.property
	var top := name.get_slice(":", 0)
	if not _has(node, top):
		return _error("%s has no property \"%s\"" % [_path(node), top])
	var before = node.get_indexed(NodePath(name))
	node.set_indexed(NodePath(name), _value(args.get("value"), before))
	return {"before": _json(before), "after": _json(node.get_indexed(NodePath(name)))}


func _call_node(args: Dictionary):
	var node := _find(args.get("path", ""))
	if node == null:
		return _no_node(args.get("path", ""))
	var given: Array = args.get("args", [])
	if args.has("emit"):
		if not node.has_signal(args.emit):
			return _error("%s has no signal \"%s\"" % [_path(node), args.emit])
		node.callv("emit_signal", [args.emit] + given)
		return {"emitted": args.emit}
	if not node.has_method(args.method):
		return _error("%s has no method \"%s\"" % [_path(node), args.method])
	var kinds := []
	for m in node.get_method_list():
		if m.name == args.method:
			kinds = m.args
	for i in given.size():
		if i < kinds.size():
			given[i] = _value(given[i], type_convert(null, kinds[i].type) if kinds[i].type != TYPE_OBJECT else null)
	return {"returned": _json(await node.callv(args.method, given))}


func _eval(args: Dictionary):
	var code: String = args.code
	var base := _find(args.get("path", ""))
	if base == null:
		base = root
	if not "\n" in code:
		var expression := Expression.new()
		if expression.parse(code, ["tree", "root", "scene"]) != OK:
			return _error(expression.get_error_text())
		var value = expression.execute([self, root, current_scene], base, false)
		return _error(expression.get_error_text()) if expression.has_execute_failed() else {"value": _json(value)}
	var script := GDScript.new()
	script.source_code = "extends RefCounted\n@warning_ignore_start(\"unused_parameter\")\nfunc run(tree, root, scene, node):\n\t" + "\n\t".join(code.split("\n")) + "\n"
	if script.reload() != OK:
		return _error("The code doesn't parse; the game's output has the line")
	return {"value": _json(await script.new().run(self, root, current_scene, base))}


func _watch(args: Dictionary):
	var node := _find(args.get("path", ""))
	if node == null:
		return _no_node(args.get("path", ""))
	var name: String = args.signal
	var count := -1
	for s in node.get_signal_list():
		if s.name == name:
			count = s.args.size()
	if count < 0:
		return _error("%s has no signal \"%s\"" % [_path(node), name])
	var path := _path(node)
	match count:
		0: node.connect(name, func(): _heard(path, name, []))
		1: node.connect(name, func(a): _heard(path, name, [a]))
		2: node.connect(name, func(a, b): _heard(path, name, [a, b]))
		3: node.connect(name, func(a, b, c): _heard(path, name, [a, b, c]))
		4: node.connect(name, func(a, b, c, d): _heard(path, name, [a, b, c, d]))
		_: return _error("Signals with more than four values can't be watched")
	return {"watching": "%s.%s" % [path, name]}


func _heard(path: String, name: String, values: Array) -> void:
	if signals.size() < 500:
		signals.append({"tick": ticks, "path": path, "signal": name, "values": values.map(_json)})


func _take_signals() -> Array:
	var out := signals
	signals = []
	return out


func _perf() -> Dictionary:
	var sorted := frame_times.duplicate()
	sorted.sort()
	var at := func(part: float):
		if sorted.is_empty():
			return null
		return sorted[int((sorted.size() - 1) * part)]
	return {
		"frames_per_second": Performance.get_monitor(Performance.TIME_FPS),
		"frame_ms": {"typical": at.call(0.5), "slowest_1_percent": at.call(0.99), "slowest": at.call(1.0), "measured": sorted.size()},
		"process_ms": Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0,
		"physics_ms": Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0,
		"memory_bytes": Performance.get_monitor(Performance.MEMORY_STATIC),
		"video_memory_bytes": Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED),
		"nodes": Performance.get_monitor(Performance.OBJECT_NODE_COUNT),
		"orphan_nodes": Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT),
		"objects": Performance.get_monitor(Performance.OBJECT_COUNT),
		"draw_calls": Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
		"active_bodies": Performance.get_monitor(Performance.PHYSICS_3D_ACTIVE_OBJECTS) + Performance.get_monitor(Performance.PHYSICS_2D_ACTIVE_OBJECTS),
	}


# --- What is where ------------------------------------------------------------------------------

func _ray(args: Dictionary):
	var from: Array = args.from
	var to: Array = args.to
	var hit := {}
	if from.size() == 3:
		var q := PhysicsRayQueryParameters3D.create(_value(from, Vector3()), _value(to, Vector3()))
		q.collide_with_areas = args.get("areas", false)
		hit = root.world_3d.direct_space_state.intersect_ray(q)
	else:
		var q := PhysicsRayQueryParameters2D.create(_value(from, Vector2()), _value(to, Vector2()))
		q.collide_with_areas = args.get("areas", false)
		hit = root.world_2d.direct_space_state.intersect_ray(q)
	if hit.is_empty():
		return {"hit": null}
	return {"hit": _path(hit.collider), "at": _json(hit.position), "normal": _json(hit.normal)}


## The thing the player sees at `x`, `y` (0 to 1 of the picture).
func _pick(args: Dictionary):
	var point: Vector2 = root.get_final_transform().affine_inverse() * (Vector2(args.x, args.y) * Vector2(root.size))
	var canvas := {"best": null}
	_pick_canvas(root, point, canvas)
	if canvas.best != null:
		return _picked(canvas.best)
	var world: Vector2 = root.canvas_transform.affine_inverse() * point
	var q2 := PhysicsPointQueryParameters2D.new()
	q2.position = world
	q2.collide_with_areas = true
	for hit in root.world_2d.direct_space_state.intersect_point(q2, 1):
		return _picked(hit.collider, _json(world))
	var camera := root.get_camera_3d()
	if camera == null:
		return {"path": null, "world": _json(world)}
	var from := camera.project_ray_origin(point)
	var toward := camera.project_ray_normal(point)
	var q3 := PhysicsRayQueryParameters3D.create(from, from + toward * camera.far)
	q3.collide_with_areas = true
	var hit3 := root.world_3d.direct_space_state.intersect_ray(q3)
	if not hit3.is_empty():
		return _picked(hit3.collider, _json(hit3.position))
	var near = null
	var distance := INF
	for node in root.find_children("*", "GeometryInstance3D", true, false):
		if node.is_visible_in_tree():
			var inverse: Transform3D = node.global_transform.affine_inverse()
			var at = node.get_aabb().intersects_ray(inverse * from, inverse.basis * toward)
			if at != null and from.distance_to(node.global_transform * at) < distance:
				distance = from.distance_to(node.global_transform * at)
				near = node
	return _picked(near, _json(from + toward * distance)) if near != null else {"path": null}


func _pick_canvas(node: Node, point: Vector2, found: Dictionary) -> void:
	if node is CanvasItem:
		if not node.visible:
			return
		var draws: bool = node.has_method("get_rect") and not (node is Container)
		if node is Control and (node.get_class() == "Control" or node.modulate.a == 0):
			draws = false
		if draws:
			var local: Vector2 = node.get_global_transform_with_canvas().affine_inverse() * point
			var rect: Rect2 = Rect2(Vector2(), node.size) if node is Control else node.get_rect()
			if rect.has_point(local):
				found.best = node
	elif node is CanvasLayer and not node.visible:
		return
	for child in node.get_children():
		_pick_canvas(child, point, found)


func _picked(node: Node, world = null) -> Dictionary:
	# A mesh or a shape is a part: the thing is the node it belongs to.
	while (node is VisualInstance3D or node is Sprite2D or node is AnimatedSprite2D) and node.get_script() == null and node.get_parent() is CollisionObject3D or node.get_parent() is CollisionObject2D:
		node = node.get_parent()
	var name := String(node.name)
	var out := {"path": _path(node), "type": node.get_class(), "name": name.get_slice("@", 1) if name.begins_with("@") else name, "world": world}
	if node.get_script() != null:
		out["script"] = node.get_script().resource_path
	if node is Label or node is Button:
		out["text"] = node.text
	return out


# --- Time, input and play -------------------------------------------------------------------------

func _time(args: Dictionary) -> Dictionary:
	if args.has("speed"):
		Engine.time_scale = clampf(float(args.speed), 0.05, 20.0)
	if args.has("seed"):
		seed(int(args.seed))
	return {"tick": ticks, "seconds": float(ticks) / Engine.physics_ticks_per_second, "speed": Engine.time_scale, "frame": frames, "game_paused_itself": paused}


func _start_scene(with_seed) -> void:
	births.clear()
	birth_counts.clear()
	gone.clear()
	inputs.clear()
	flight.clear()
	moments.clear()
	ticks = 0
	paused = false
	if with_seed != null:
		seed(int(with_seed))
	if scene_path != "":
		change_scene_to_file(scene_path)


func _open_scene(args: Dictionary):
	var path: String = args.get("path", "")
	if path == "":
		path = scene_path
	if not ResourceLoader.exists(path):
		return _error("There is no scene " + path)
	scene_path = path
	_let_go()
	_start_scene(args.get("seed"))
	while current_scene == null or current_scene.scene_file_path != ResourceUID.ensure_path(path) or not current_scene.is_node_ready():
		await process_frame
	return _about()


func _tick() -> void:
	if current_scene == null or not current_scene.is_node_ready():
		return
	if not plan.is_empty():
		_plan_tick()
	if not recording.is_empty() and ticks % int(recording.every) == 0:
		_record_frame()
	ticks += 1


func _play_all(play: Dictionary) -> void:
	var done = await _play(play)
	_send("played", [int(done.ran), str(done.state)])


## Plays events by tick, answers values by tick, and ends at `ticks`.
func _play(args: Dictionary):
	if not plan.is_empty():
		return _error("The game is already playing a sequence")
	plan = {"from": ticks, "events": args.get("events", []), "next": 0, "watch": args.get("watch", []), "last": {}, "ticks": int(args.ticks), "done": false,
		"shots": args.get("shots", [])}
	var mine := plan
	while not mine.done:
		await process_frame
	return {"tick": ticks, "ran": ticks - int(mine.from), "state": hash(var_to_str(_state().nodes))}


func _plan_tick() -> void:
	var now := ticks - int(plan.from)
	for i in plan.watch.size():
		var w: Dictionary = plan.watch[i]
		if now < int(w.from) or now > int(w.to):
			continue
		var value = _watched(w)
		var text := JSON.stringify(value, "", false, true)
		if plan.last.get(i) != text:
			plan.last[i] = text
			_send("value", [i, now, text])
	for shot in plan.shots:
		if int(shot) == now and DisplayServer.get_name() != "headless":
			_send("shot", [now, root.get_texture().get_image().save_png_to_buffer()])
	if now >= plan.ticks:
		_let_go()
		plan.done = true
		plan = {}
		return
	while plan.next < plan.events.size() and int(plan.events[plan.next].at) <= now:
		_inject(plan.events[plan.next])
		plan.next += 1
	Input.flush_buffered_events()


func _watched(w: Dictionary):
	if w.has("expression"):
		var got = _eval_now(w.expression)
		return got
	var node := _find(w.node)
	if node == null:
		return {"$missing": w.node}
	var top: String = w.property.get_slice(":", 0)
	return _json(node.get_indexed(NodePath(w.property))) if _has(node, top) else {"$missing": w.property}


func _eval_now(code: String):
	var expression := Expression.new()
	if expression.parse(code, ["tree", "root", "scene"]) != OK:
		return {"$missing": expression.get_error_text()}
	var value = expression.execute([self, root, current_scene], current_scene, false)
	return {"$missing": expression.get_error_text()} if expression.has_execute_failed() else _json(value)


func _wait(args: Dictionary):
	var until := ticks + int(args.get("ticks", 600))
	while ticks < until:
		var value = _eval_now(args.expression)
		if value is Dictionary and value.has("$missing"):
			return _error(value["$missing"])
		if value:
			return {"tick": ticks, "value": value}
		await physics_frame
	return _error("Still not true after %d ticks" % int(args.get("ticks", 600)))


func _inject(e: Dictionary) -> void:
	var event: InputEvent
	match e.type:
		"key":
			event = InputEventKey.new()
			event.physical_keycode = int(e.key)
			event.keycode = int(e.key)
			event.key_label = int(e.key)
			event.unicode = int(e.get("unicode", 0))
			event.shift_pressed = e.get("shift", false)
			event.ctrl_pressed = e.get("ctrl", false)
			event.alt_pressed = e.get("alt", false)
			event.meta_pressed = e.get("meta", false)
		"button":
			event = InputEventMouseButton.new()
			event.button_index = int(e.button)
			event.button_mask = 1 << (int(e.button) - 1) if e.pressed and int(e.button) <= 3 else 0
		"move":
			event = InputEventMouseMotion.new()
		"action":
			event = InputEventAction.new()
			event.action = e.action
			event.strength = e.get("strength", 1.0)
		"pad":
			event = InputEventJoypadButton.new()
			event.button_index = int(e.button)
			event.pressure = 1.0 if e.pressed else 0.0
		"stick":
			event = InputEventJoypadMotion.new()
			event.axis = int(e.axis)
			event.axis_value = e.value
	if event is InputEventMouse:
		event.position = Vector2(e.x, e.y) * Vector2(root.size)
		event.global_position = event.position
		if event is InputEventMouseMotion:
			event.relative = Vector2(e.get("dx", 0.0), e.get("dy", 0.0)) * Vector2(root.size)
	if e.has("pressed"):
		event.pressed = e.pressed
		var id := "%s:%s" % [e.type, e.get("key", e.get("button", e.get("action", "")))]
		if e.pressed:
			held[id] = e
		else:
			held.erase(id)
	Input.parse_input_event(event)


## Lets go of everything the IDE still holds.
func _let_go() -> void:
	for e in held.values():
		var up: Dictionary = e.duplicate()
		up["pressed"] = false
		_inject(up)
	held.clear()
	Input.flush_buffered_events()


func _saw(event: InputEvent) -> void:
	if event.is_echo() or inputs.size() >= MAX_INPUTS:
		return
	var e := {"at": ticks}
	if event is InputEventKey:
		e.merge({"type": "key", "key": event.physical_keycode if event.physical_keycode != 0 else event.keycode, "pressed": event.pressed})
	elif event is InputEventMouseButton:
		e.merge({"type": "button", "button": event.button_index, "pressed": event.pressed})
	elif event is InputEventMouseMotion:
		e.merge({"type": "move", "dx": event.relative.x / root.size.x, "dy": event.relative.y / root.size.y})
	elif event is InputEventAction:
		e.merge({"type": "action", "action": String(event.action), "pressed": event.pressed})
	elif event is InputEventJoypadButton:
		e.merge({"type": "pad", "button": event.button_index, "pressed": event.pressed})
	elif event is InputEventJoypadMotion:
		e.merge({"type": "stick", "axis": event.axis, "value": event.axis_value})
	else:
		return
	if event is InputEventMouse:
		var place: Vector2 = root.get_final_transform() * event.position / Vector2(root.size)
		e["x"] = place.x
		e["y"] = place.y
	inputs.append(e)


# --- Pictures ----------------------------------------------------------------------------------------

func _shot(args: Dictionary):
	if DisplayServer.get_name() == "headless":
		return _error("This run draws no pictures (it runs headless)")
	var picture: Image
	if args.has("camera") or (args.has("from") and args.has("look_at")):
		# In a view of its own: the player's picture, the recorder and a clip keep the game's camera.
		var look := Camera3D.new()
		if args.has("camera"):
			var other := _find(args.camera)
			if not other is Camera3D:
				look.free()
				return _error("%s is not a 3D camera" % args.camera)
			for property in ["projection", "fov", "size", "near", "far", "keep_aspect", "cull_mask", "environment", "attributes", "h_offset", "v_offset", "frustum_offset"]:
				look.set(property, other.get(property))
			look.transform = other.global_transform
		else:
			var from: Vector3 = _value(args.from, Vector3())
			var to: Vector3 = _value(args.look_at, Vector3())
			var way := from.direction_to(to)
			look.look_at_from_position(from, to, Vector3.BACK if absf(way.y) > 0.999 else Vector3.UP)
		var view := SubViewport.new()
		view.size = root.size
		view.world_3d = root.find_world_3d()
		view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		view.add_child(look)
		helper.add_child(view, false, Node.INTERNAL_MODE_BACK)
		look.make_current()
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		picture = view.get_texture().get_image()
		view.queue_free()
	else:
		await RenderingServer.frame_post_draw
		picture = root.get_texture().get_image()
	var width: int = int(args.get("width", 0))
	if width > 0 and width < picture.get_width():
		picture.resize(width, roundi(float(width) * picture.get_height() / picture.get_width()), Image.INTERPOLATE_BILINEAR)
	var bytes := picture.save_jpg_to_buffer(0.8) if args.get("format", "png") == "jpg" else picture.save_png_to_buffer()
	return {"width": picture.get_width(), "height": picture.get_height(), "tick": ticks, "$picture": bytes}


func _record(args: Dictionary):
	if args.get("on", true):
		if DisplayServer.get_name() == "headless":
			return _error("This run draws no pictures (it runs headless)")
		recording = {"every": maxi(1, int(args.get("every", 6))), "width": int(args.get("width", 640)), "from": ticks}
		return {"from": ticks}
	var from: int = recording.get("from", ticks)
	recording = {}
	return {"from": from, "to": ticks}


func _record_frame() -> void:
	var picture := root.get_texture().get_image()
	var width: int = mini(recording.width, picture.get_width())
	picture.resize(width, roundi(float(width) * picture.get_height() / picture.get_width()), Image.INTERPOLATE_BILINEAR)
	_send("frame", [ticks - int(recording.from), picture.get_width(), picture.get_height(), picture.save_jpg_to_buffer(0.75)])


## The flight recorder: a small picture four times a second and the game's state once a second.
func _fly(_delta: float) -> void:
	if current_scene == null or not current_scene.is_node_ready():
		return
	var now := Time.get_ticks_msec()
	if flight_wait > 0:
		flight_wait -= 1
		if flight_wait == 0:
			var picture := small.get_texture().get_image()
			flight.append({"ms": last_flight, "tick": ticks, "jpg": picture.save_jpg_to_buffer(0.7)})
			while flight.size() > 0 and flight[0].ms < now - KEEP_MS:
				flight.pop_front()
	# Nothing new happens while the game stands still.
	var moved: bool = flight.is_empty() or flight[-1].tick != ticks
	if moved and flight_wait == 0 and now - last_flight >= RECORD_MS and DisplayServer.get_name() != "headless":
		last_flight = now
		_ask_small()
		flight_wait = 2
	if moved and now - last_moment >= moment_every:
		last_moment = now
		var started := Time.get_ticks_usec()
		moments.append({"ms": now, "tick": ticks, "state": _state()})
		# A big scene is read less often, so the game stays smooth.
		moment_every = clampi(int((Time.get_ticks_usec() - started) * 0.25), 1000, 10000)
		while moments.size() > 1 and moments[0].ms < now - KEEP_MS:
			moments.pop_front()


## The picture is made small on the graphics card, so reading it back costs little.
func _ask_small() -> void:
	if small == null:
		small = SubViewport.new()
		small.disable_3d = true
		var view := TextureRect.new()
		view.texture = root.get_texture()
		view.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		view.set_anchors_preset(Control.PRESET_FULL_RECT)
		small.add_child(view)
		helper.add_child(small, false, Node.INTERNAL_MODE_BACK)
	var width := mini(SMALL, root.size.x)
	small.size = Vector2i(width, maxi(1, roundi(float(width) * root.size.y / root.size.x)))
	small.render_target_update_mode = SubViewport.UPDATE_ONCE


func _flight() -> Dictionary:
	var now := Time.get_ticks_msec()
	return {
		"now": ticks, "ticksPerSecond": Engine.physics_ticks_per_second,
		"frames": flight.map(func(f): return {"tick": f.tick, "ago": now - f.ms}),
		"moments": moments.map(func(m): return m.tick),
		"inputs": inputs.filter(func(i): return i.type != "move" and (flight.is_empty() or i.at >= flight[0].tick)),
	}


func _flight_frame(args: Dictionary):
	var best = null
	for f in flight:
		if best == null or absi(f.tick - int(args.tick)) < absi(best.tick - int(args.tick)):
			best = f
	return _error("The recorder has no picture of that moment") if best == null else {"tick": best.tick, "$picture": best.jpg}


# --- State -------------------------------------------------------------------------------------------

func _key(node: Node) -> String:
	return births.get(node.get_instance_id(), "")


func _node_added(node: Node) -> void:
	if node == helper or (helper != null and helper.is_ancestor_of(node)) or node == root:
		return
	var parent := node.get_parent()
	var above := "" if parent == root or parent == null else _key(parent)
	var name := String(node.name)
	if name.begins_with("@"):
		var script: Script = node.get_script()
		var kind := "%s/%s#%s" % [above, node.get_class(), "" if script == null else script.resource_path]
		birth_counts[kind] = birth_counts.get(kind, 0) + 1
		births[node.get_instance_id()] = "%s:%d" % [kind, birth_counts[kind]]
	else:
		births[node.get_instance_id()] = above + "/" + name


func _node_removed(node: Node) -> void:
	var key := _key(node)
	if key == "":
		return
	births.erase(node.get_instance_id())
	gone[key] = true
	# The game changed or restarted its scene: the next one counts from the start.
	if key.count("/") == 1 and not "#" in key:
		for old in gone.keys():
			if old == key or old.begins_with(key + "/"):
				gone.erase(old)
		for old in birth_counts.keys():
			if old.begins_with(key + "/"):
				birth_counts.erase(old)


func _plain(value) -> bool:
	match typeof(value):
		TYPE_NIL, TYPE_OBJECT, TYPE_CALLABLE, TYPE_SIGNAL, TYPE_RID:
			return false
		TYPE_ARRAY:
			return value.all(_plain)
		TYPE_DICTIONARY:
			return value.values().all(_plain) and value.keys().all(_plain)
	return true


## What can be put back: places, speeds, timers, animations, words and the scripts' own values.
func _state() -> Dictionary:
	var nodes := {}
	var lost := {}
	var count := 0
	for node in root.find_children("*", "", true, false):
		if node == helper or helper.is_ancestor_of(node):
			continue
		count += 1
		if count > MAX_NODES:
			lost["Nodes after the first %d" % MAX_NODES] = true
			break
		var values := {}
		if node is Node3D:
			values["transform"] = node.transform
			values["visible"] = node.visible
		elif node is Node2D:
			values["transform"] = node.transform
			values["visible"] = node.visible
		elif node is Control:
			values["visible"] = node.visible
			if "text" in node:
				values["text"] = node.text
		if node is CharacterBody3D or node is CharacterBody2D:
			values["velocity"] = node.velocity
		elif node is RigidBody3D or node is RigidBody2D:
			values["linear_velocity"] = node.linear_velocity
			values["angular_velocity"] = node.angular_velocity
		elif node is Timer and not node.is_stopped():
			values["$timer"] = [node.time_left, node.wait_time]
		elif node is AnimationPlayer and node.is_playing():
			values["$animation"] = [String(node.current_animation), node.current_animation_position]
		for name in _script_names(node):
			var value = node.get(name)
			if _plain(value):
				values[name] = value
			elif value != null and not value is Node and not value is Resource:
				lost["%s in %s" % [name, node.get_script().resource_path.get_file()]] = true
		if not values.is_empty():
			nodes[_key(node)] = {"values": var_to_str(values), "scene": node.scene_file_path, "parent": _key(node.get_parent())}
	var opened := scene_path if current_scene == null or current_scene.scene_file_path == "" else current_scene.scene_file_path
	return {"scene": opened, "tick": ticks, "nodes": nodes, "gone": gone.keys(), "lost": lost.keys()}


func _by_key() -> Dictionary:
	var out := {}
	for node in root.find_children("*", "", true, false):
		if _key(node) != "":
			out[_key(node)] = node
	return out


## Puts a state back into a fresh start of its scene; `tick` takes it from the flight recorder.
func _restore(args: Dictionary):
	var state: Dictionary = args.get("state", {})
	if args.has("tick"):
		for m in moments:
			if m.tick <= int(args.tick) or state.is_empty():
				state = m.state
		if state.is_empty():
			return _error("The recorder has no state of that moment")
	var kept_moments := moments
	var kept_flight := flight
	while current_scene == null or not current_scene.is_node_ready():
		await process_frame
	if args.get("restart", true) or current_scene.scene_file_path != ResourceUID.ensure_path(state.scene):
		var opened = await _open_scene({"path": state.scene})
		if opened is Dictionary and opened.has("$error"):
			return opened
		moments = kept_moments
		flight = kept_flight
	var here := _by_key()
	for key in state.gone:
		if here.has(key) and not state.nodes.has(key):
			here[key].free()
			here.erase(key)
	var missing := []
	var restored := 0
	for key in state.nodes:
		var saved: Dictionary = state.nodes[key]
		var node: Node = here.get(key)
		if not is_instance_valid(node):
			if saved.scene != "" and here.has(saved.parent) and ResourceLoader.exists(saved.scene):
				node = load(saved.scene).instantiate()
				here[saved.parent].add_child(node)
			else:
				missing.append(key.get_file().get_slice("#", 0))
				continue
		_put(node, str_to_var(saved.values))
		restored += 1
	ticks = int(state.tick)
	return {"tick": ticks, "restored": restored, "missing": missing.slice(0, 20), "lost": state.lost}


func _put(node: Node, values: Dictionary) -> void:
	for name in values:
		match name:
			"$timer":
				node.start(values[name][0])
				node.wait_time = values[name][1]
			"$animation":
				if node.has_animation(values[name][0]):
					node.play(values[name][0])
					node.seek(values[name][1], true)
			_:
				# A value whose type the new version changed starts again.
				if name in node and (node.get(name) == null or typeof(node.get(name)) == typeof(values[name])):
					node.set(name, values[name])


# --- Values over the wire ------------------------------------------------------------------------------

func _json(value):
	match typeof(value):
		TYPE_NIL, TYPE_BOOL, TYPE_INT, TYPE_STRING:
			return value
		TYPE_FLOAT:
			return value if is_finite(value) else str(value)
		TYPE_STRING_NAME, TYPE_NODE_PATH:
			return String(value)
		TYPE_VECTOR2, TYPE_VECTOR2I:
			return [value.x, value.y]
		TYPE_VECTOR3, TYPE_VECTOR3I:
			return [value.x, value.y, value.z]
		TYPE_VECTOR4, TYPE_VECTOR4I, TYPE_QUATERNION:
			return [value.x, value.y, value.z, value.w]
		TYPE_COLOR:
			return "#" + value.to_html()
		TYPE_ARRAY:
			return value.slice(0, 200).map(_json)
		TYPE_DICTIONARY:
			var out := {}
			for key in value.keys().slice(0, 200):
				out[str(key)] = _json(value[key])
			return out
		TYPE_OBJECT:
			if not is_instance_valid(value):
				return null
			if value is Node:
				return "node " + (_path(value) if value.is_inside_tree() else String(value.name))
			if value is Resource and value.resource_path != "":
				return "resource " + value.resource_path
			return "object " + value.get_class()
	return var_to_str(value) if typeof(value) < TYPE_PACKED_BYTE_ARRAY else str(value).left(500)


## `value` as the type of `like`.
func _value(value, like):
	match typeof(like):
		TYPE_VECTOR2: return Vector2(value[0], value[1])
		TYPE_VECTOR2I: return Vector2i(value[0], value[1])
		TYPE_VECTOR3: return Vector3(value[0], value[1], value[2])
		TYPE_VECTOR3I: return Vector3i(value[0], value[1], value[2])
		TYPE_COLOR: return Color(str(value))
		TYPE_INT: return int(value)
		TYPE_FLOAT: return float(value)
		TYPE_BOOL: return bool(value)
		TYPE_STRING: return str(value)
		TYPE_STRING_NAME: return StringName(str(value))
		TYPE_NODE_PATH: return NodePath(str(value))
		TYPE_NIL: return value
		TYPE_OBJECT:
			return _find(value) if value is String else value
	return str_to_var(value) if value is String else value
