// Seat names stay stable across clients. Each shell has a darker seam colour.
export const jackets={
  Ember:[0xe65c2d,0x893520],
  Lagoon:[0x127f86,0x154652],
  Cobalt:[0x406fae,0x233c64],
  Berry:[0xb93248,0x691d32],
  Alpine:[0xe8a831,0x89521e],
  Pine:[0x407555,0x1b4239],
  Violet:[0x8865a3,0x483156],
  Graphite:[0x414e62,0x1b2535]
};

export function paintJacket(mount,name='Ember'){
  const [outer,trim]=jackets[name]??jackets.Ember;
  mount.traverse(({material,userData})=>{
    if(material?.name==='jacket')material.color.setHex(outer);
    if(material?.name==='trim')material.color.setHex(trim);
    userData?.paintDeckAccents?.(outer);
  });
}
