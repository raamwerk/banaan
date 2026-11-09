import { navKind, sharedSection } from './route-transitions';

describe('route transitions', () => {
  it('slides forward going deeper into the vault and back coming out', () => {
    expect(navKind([], ['item', 'a'])).toBe('forward');
    expect(navKind(['item', 'a'], ['item', 'a', 'edit'])).toBe('forward');
    expect(navKind([], ['new', 'login'])).toBe('forward');
    expect(navKind(['item', 'a', 'edit'], ['item', 'a'])).toBe('back');
    expect(navKind(['item', 'a'], [])).toBe('back');
  });

  it('crossfades between sections and between siblings', () => {
    expect(navKind([], ['generator'])).toBe('switch');
    expect(navKind(['settings'], ['item', 'a'])).toBe('switch');
    expect(navKind(['item', 'a'], ['item', 'b'])).toBe('switch');
  });

  it('knows when a navigation stays inside one section', () => {
    expect(sharedSection([], ['new', 'login'])).toBe('vault');
    expect(sharedSection(['item', 'a'], ['item', 'b'])).toBe('vault');
    expect(sharedSection(['item', 'a'], ['settings'])).toBeNull();
  });
});
