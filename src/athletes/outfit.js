// The first pair preserves the original ski palette. The second shade
// darkens the matching hem, hood lining and sleeve patches.
export const jackets={
  Ember:[0xf45812,0x88260d],
  Lagoon:[0x00b4a6,0x00505b],
  Cobalt:[0x296bfa,0x172a89],
  Berry:[0xe23278,0x79133e],
  Alpine:[0xf4c229,0x995614],
  Pine:[0x28824c,0x103e30]
};

export function paintJacket(mount,name='Ember'){
  const [outer,trim]=jackets[name];
  mount.traverse(({material})=>{
    if(material?.name==='jacket')material.color.setHex(outer);
    if(material?.name==='trim')material.color.setHex(trim);
  });
}
