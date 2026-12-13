// Node and direct evaluation bundles use the reference pack via package.json.
// The site build resolves the same specifiers against its validated selection.
export {default as mountain} from '#mountain/manifest.json' with {type:'json'};
export {default as features} from '#mountain/features.json' with {type:'json'};
export {default as roadsLayer} from '#mountain/roads.json' with {type:'json'};
export {default as pisteLayer} from '#mountain/pistes.json' with {type:'json'};
