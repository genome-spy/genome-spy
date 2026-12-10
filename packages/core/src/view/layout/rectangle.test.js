import { expect, test } from "vitest";
import Rectangle, { withPresentation } from "./rectangle.js";
import Padding from "./padding.js";

test("Rectangle creation", () => {
    const r = Rectangle.create(1, 2, 3, 4);
    expect(r.x).toEqual(1);
    expect(r.y).toEqual(2);
    expect(r.width).toEqual(3);
    expect(r.height).toEqual(4);
});

test("unionAll uses arranged values", () => {
    let offset = 0;
    const shift = Rectangle.fromPresentation((out) => {
        out.x = offset;
    });
    offset = 100;
    const first = Rectangle.create(1, 2, 3, 4).translateBy(shift);
    const second = Rectangle.create(3, 1, 5, 3);

    expect(Rectangle.unionAll([first, second])).toEqual(
        Rectangle.create(1, 1, 7, 5)
    );
    expect(Rectangle.unionAll([first.snapshot(), second])).toEqual(
        Rectangle.create(3, 1, 101, 5)
    );
    expect(Rectangle.unionAll([])).toBeUndefined();
});

test("equals", () => {
    const r = Rectangle.create(1, 2, 3, 4);
    expect(r.equals(r)).toBeTruthy();
    expect(r.equals(Rectangle.create(1, 2, 3, 4))).toBeTruthy();
    expect(r.equals(undefined)).toBeFalsy();
});

test("x2 and y2 calculation", () => {
    const r = Rectangle.create(1, 2, 3, 4);
    expect(r.x2).toEqual(4);
    expect(r.y2).toEqual(6);
});

test("translate", () => {
    const r = Rectangle.create(1, 2, 3, 4).translate(2, 3);
    expect(r.x).toEqual(3);
    expect(r.y).toEqual(5);
    expect(r.width).toEqual(3);
    expect(r.height).toEqual(4);
});

test("composes offsets and samples each scope once", () => {
    let scroll = 0;
    let reads = 0;
    const origin = Rectangle.fromPresentation((out) => {
        reads++;
        out.x = scroll;
    });
    reads = 0;
    const first = Rectangle.create(1, 2, 3, 4).translateBy(origin);
    const second = first.translate(3, 4);
    const previous = second.snapshot();

    scroll = -2;
    withPresentation(() => {
        expect(first.presented()).toEqual(Rectangle.create(-1, 2, 3, 4));
        expect(second.presented()).toEqual(Rectangle.create(2, 6, 3, 4));
    });

    expect(reads).toBe(2);
    expect(previous).toEqual(Rectangle.create(4, 6, 3, 4));
    expect(second).toEqual(previous);
});

test("expand", () => {
    const r = Rectangle.create(1, 2, 3, 4).expand(
        Padding.createFromRecord({ top: 2, right: 3, bottom: 4, left: 5 })
    );

    expect(r.x).toEqual(-4);
    expect(r.width).toEqual(11);
    expect(r.y).toEqual(0);
    expect(r.height).toEqual(10);
});

test("shrink", () => {
    const r = Rectangle.create(1, 2, 3, 4).shrink(
        Padding.createUniformPadding(1)
    );

    expect(r.x).toEqual(2);
    expect(r.width).toEqual(1);
    expect(r.y).toEqual(3);
    expect(r.height).toEqual(2);
});

test("modify", () => {
    const r = Rectangle.create(1, 2, 3, 4);
    const m = r.modify({ x: 5 });

    expect(m.equals(r)).toBeFalsy();
    expect(m.equals(Rectangle.create(5, 2, 3, 4))).toBeTruthy();
});

test("intersect", () => {
    const a = Rectangle.create(1, 1, 6, 3);
    const b = Rectangle.create(5, 2, 3, 4);
    const c = Rectangle.create(5, 2, 2, 2);

    expect(a.intersect(b).equals(c)).toBeTruthy();
    expect(a.intersect(b).isDefined()).toBeTruthy();

    const x = Rectangle.create(1, 1, 1, 1);
    const y = Rectangle.create(3, 3, 1, 1);

    expect(x.intersect(y).isDefined()).toBeFalsy();
});

test("intersectX clips horizontal bounds and preserves vertical bounds", () => {
    const a = Rectangle.create(1, 1, 6, 3);
    const b = Rectangle.create(5, 2, 3, 4);
    const c = Rectangle.create(5, 1, 2, 3);

    expect(a.intersectX(b).equals(c)).toBeTruthy();
    expect(a.intersectX(b).isDefined()).toBeTruthy();

    const x = Rectangle.create(1, 1, 1, 1);
    const y = Rectangle.create(3, 1, 1, 1);

    expect(x.intersectX(y).isDefined()).toBeFalsy();
});

test("intersectY clips vertical bounds and preserves horizontal bounds", () => {
    const a = Rectangle.create(1, 1, 6, 3);
    const b = Rectangle.create(5, 2, 3, 4);
    const c = Rectangle.create(1, 2, 6, 2);

    expect(a.intersectY(b).equals(c)).toBeTruthy();
    expect(a.intersectY(b).isDefined()).toBeTruthy();

    const x = Rectangle.create(1, 1, 1, 1);
    const y = Rectangle.create(1, 3, 1, 1);

    expect(x.intersectY(y).isDefined()).toBeFalsy();
});

test("union", () => {
    const a = Rectangle.create(1, 1, 6, 3);
    const b = Rectangle.create(5, 2, 3, 4);
    const c = Rectangle.create(1, 1, 7, 5);

    expect(a.union(b).equals(c)).toBeTruthy();
});

test("isDefined", () => {
    expect(Rectangle.create(0, 0, 1, 1).isDefined()).toBeTruthy();
    expect(Rectangle.create(0, 0, 0, 0).isDefined()).toBeTruthy();

    expect(Rectangle.create(0, 0, -1, 0).isDefined()).toBeFalsy();
    expect(Rectangle.create(0, 0, 0, -1).isDefined()).toBeFalsy();
});

test("containsPoint", () => {
    const r = Rectangle.create(1, 2, 3, 4);

    expect(r.containsPoint(0, 0)).toBeFalsy();
    expect(r.containsPoint(0, 10)).toBeFalsy();
    expect(r.containsPoint(10, 0)).toBeFalsy();
    expect(r.containsPoint(10, 10)).toBeFalsy();

    expect(r.containsPoint(2, 0)).toBeFalsy();
    expect(r.containsPoint(2, 10)).toBeFalsy();
    expect(r.containsPoint(0, 3)).toBeFalsy();
    expect(r.containsPoint(10, 3)).toBeFalsy();

    // Inclusive corner
    expect(r.containsPoint(1, 2)).toBeTruthy();

    // Inside
    expect(r.containsPoint(2, 3)).toBeTruthy();

    // Exclusive corner
    expect(r.containsPoint(4, 6)).toBeFalsy();
});

test("normalizePoint", () => {
    const r = Rectangle.create(1, 2, 6, 4);

    expect(r.normalizePoint(1, 2)).toEqual({ x: 0, y: 0 });
    expect(r.normalizePoint(7, 2)).toEqual({ x: 1, y: 0 });
    expect(r.normalizePoint(4, 4)).toEqual({ x: 0.5, y: 0.5 });

    expect(r.normalizePoint(1, 6, true)).toEqual({ x: 0, y: 0 });
});

test("denormalizePoint", () => {
    const r = Rectangle.create(1, 2, 6, 4);

    expect(r.denormalizePoint(0, 0)).toEqual({ x: 1, y: 2 });
    expect(r.denormalizePoint(1, 0)).toEqual({ x: 7, y: 2 });
    expect(r.denormalizePoint(0.5, 0.5)).toEqual({ x: 4, y: 4 });

    expect(r.denormalizePoint(0, 0, true)).toEqual({ x: 1, y: 6 });
});
