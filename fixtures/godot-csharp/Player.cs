using Godot;

namespace CoinRun;

/// <summary>The ball the player steers: WASD or arrows to roll, Space to jump.</summary>
public partial class Player : CharacterBody3D
{
    private const float Speed = 7f;
    private const float JumpVelocity = 6f;
    private const float Gravity = 16f;

    private Vector3 _start;

    public override void _Ready() => _start = Position;

    public override void _PhysicsProcess(double delta)
    {
        var velocity = Velocity;
        velocity.Y = IsOnFloor() ? 0 : velocity.Y - Gravity * (float)delta;
        if (IsOnFloor() && Input.IsPhysicalKeyPressed(Key.Space)) velocity.Y = JumpVelocity;

        var direction = new Vector3(
            Axis(Key.A, Key.Left, Key.D, Key.Right), 0, Axis(Key.W, Key.Up, Key.S, Key.Down)).Normalized();
        velocity.X = direction.X * Speed;
        velocity.Z = direction.Z * Speed;
        Velocity = velocity;
        MoveAndSlide();

        if (Position.Y < -5) (Position, Velocity) = (_start, Vector3.Zero);
    }

    private static float Axis(Key minus, Key minusAlt, Key plus, Key plusAlt)
    {
        bool down = Input.IsPhysicalKeyPressed(minus) || Input.IsPhysicalKeyPressed(minusAlt);
        bool up = Input.IsPhysicalKeyPressed(plus) || Input.IsPhysicalKeyPressed(plusAlt);
        return (up ? 1 : 0) - (down ? 1 : 0);
    }
}
