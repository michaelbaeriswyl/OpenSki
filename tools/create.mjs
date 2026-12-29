// A fresh workspace keeps a creator's pack and game separate from the
// reference mountain, the source checkout's dist/, and earlier attempts.
import {writeFileSync,copyFileSync,cpSync,mkdtempSync,readFileSync,realpathSync,rmSync,statSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {validateLifts} from './pack.mjs';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';

function localRecipe(file){
  const filename=realpathSync(file),base=resolve(filename,'..');
  if(!statSync(filename).isFile())throw Error('Expected a regular recipe file');
  const recipe=JSON.parse(readFileSync(filename,'utf8'));
  if(!/^[a-z][a-z0-9-]{0,63}$/.test(recipe.id)||typeof recipe.id!=='string'||recipe.id==='schwarzsee')
    throw Error('Choose a new mountain id. Schwarzsee is reserved.');
  // Only local inputs below the selected recipe folder. Resolve links too.
  if(!Array.isArray(recipe.dem)||!recipe.dem.length)throw Error('Expected a list of elevation tiles');
  const paths=[...recipe.dem];
  for(const key of ['trees','horizon','water','roads','pistes','features']){
    if(recipe[key])paths.push(recipe[key].path);
  }
  for(const path of paths){
    if(typeof path!=='string'||isAbsolute(path)||path.split(/[\\/]/).includes('..'))
      throw Error('Use relative recipe inputs without parent segments');
    const source=realpathSync(resolve(base,path));
    const name=relative(base,source);
    if(isAbsolute(name)||name==='..'||name.startsWith('..'+sep))throw Error('Input outside recipe folder');
    if(!statSync(source).isFile())throw Error('Expected a regular input file');
  }
  // A duplicate support can be caught before reading nine million DEM cells.
  // The generator still validates the complete pack after conversion.
  if(recipe.features){
    const file=resolve(base,recipe.features.path);
    if(statSync(file).size>16*1024*1024)throw Error('Features exceed 16 MiB');
    validateLifts(JSON.parse(readFileSync(file,'utf8')));
  }
  return {id:recipe.id,args:['--config',filename]};
}

function selectStarts(root,id){
  const evaluate=(...options)=>{
    try{
      return JSON.parse(execFileSync(process.execPath,['tools/check-runs.mjs',id,root,...options],
        {encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','inherit']}));
    }catch(error){
      if(error.status===1&&error.stdout?.includes('"recommended": []'))
        throw Error('No clear four-sport launch found. Try another sector or inspect the mapped pistes.');
      throw error;
    }
  };
  const result=evaluate('--recommend');
  const file=join(root,'mountains',id,'manifest.json');
  const pack=JSON.parse(readFileSync(file,'utf8'));
  pack.starts=result.recommended;
  writeFileSync(file,JSON.stringify(pack,null,2)+'\n');
  const replay=evaluate();
  writeFileSync(join(root,'eval.json'),JSON.stringify({...replay,search:result.search},null,2)+'\n');
  const cleared=replay.launches.filter(q=>q.tests.some(t=>t.clearedOneMetre)).length;
  console.log(result.search.tested,'candidates,',replay.launches.length,'starts passed in all sports,',cleared,'with Speed Flyer clearance above 1 m');
}

export function createMountain(args){
  const started=performance.now();
  const {values:{fixture,config,hour,swiss,center,osm,dhm25}}=parseArgs({args,options:{
    swiss:{type:'string'},center:{type:'string'},osm:{type:'string'},dhm25:{type:'string'},
    fixture:{type:'boolean'},config:{type:'string'},hour:{type:'string'}
  }});
  if([fixture,config,swiss].filter(Boolean).length!==1)throw Error('Choose --fixture, --config <local recipe.json> or --swiss <place>');
  if(!swiss&&[center,osm,dhm25].some(k=>k!==undefined))throw Error('Sector and source overrides require --swiss');
  if(hour!==undefined){
    if(!/^(?:0?[6-9]|1[0-7]):(?:00|30)$|^18:00$/.test(hour))
      throw Error('Use a half hour from 06:00 to 18:00');
  }
  const root=mkdtempSync(resolve('.openski-preview-'));
  try{
    const stage=join(root,'inputs');
    if(swiss){
      const options=Object.entries({center,osm,dhm25}).flatMap(([k,v])=>v===undefined?[]:['--'+k,v]);
      execFileSync('python3',['tools/generator/swiss.py','--output',stage,...options,'--',swiss],{stdio:'inherit'});
    }
    const input=fixture?{id:'test-ridge',args:['--fixture']}:localRecipe(swiss?join(stage,'recipe.json'):config);
    if(hour!==undefined){
      const [h,m]=hour.split(':').map(Number);
      input.args.push('--start-hour',String(h+m/60));
    }
    for(const name of ['src','licenses','LICENSE','NOTICES.md','package.json','tools']){
      cpSync(name,join(root,name),{recursive:true,filter:path=>path!=='src/app/assets'&&!path.endsWith('__pycache__')});
    }
    const run=(cmd,...params)=>execFileSync(cmd,params,{cwd:root,stdio:'inherit'});
    run('python3','tools/generator/generate.py',...input.args,'--output','mountains/'+input.id);
    if(swiss){
      for(const file of ['sources.json','tiles-source.json'])copyFileSync(join(stage,file),join(root,file));
      rmSync(stage,{recursive:true});
      selectStarts(root,input.id);
    }
    run(process.execPath,'tools/build-site.mjs','--mountain',input.id);
    if(swiss){
      const file=join(root,'sources.json');
      const report=JSON.parse(readFileSync(file,'utf8'));
      report.timingSeconds.total=Math.round((performance.now()-started)/10)/100;
      writeFileSync(file,JSON.stringify(report,null,2)+'\n');
      console.log('Built in',report.timingSeconds.total,'seconds. Source details and limitations in',file);
      for(const gap of report.gaps.slice(0,6))console.log(' •',gap);
    }
    return root;
  }catch(error){
    rmSync(root,{recursive:true,force:true});
    throw error;
  }
}

if(import.meta.main){
  const {version}=JSON.parse(readFileSync('package.json','utf8'));
  // A source export or preview may sit inside an unrelated Git checkout.
  const git=spawnSync('git',['--git-dir=.git','rev-parse','--short','HEAD'],{encoding:'utf8'});
  console.log(`OpenSki engine v${version}`+(git.status===0?` (HEAD ${git.stdout.trim()})`:''));
  const root=createMountain(process.argv.slice(2));
  const game=join(root,'dist/index.html');
  if(!readFileSync(game,'utf8').includes('id="version">v'+version+'</small>')){
    throw Error('The preview version does not match OpenSki v'+version+'. Check the source checkout.');
  }
  console.log('Local game',pathToFileURL(game).href);
}
