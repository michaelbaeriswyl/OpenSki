import {fitEquipment} from './ski-kit.mjs'
import {fitHelmet} from './helmet-fit.mjs'

export function fitKit(mount){
 const helmet=mount.getObjectByName('helmet')
 helmet.parent.userData.down=true
 const gaiter=helmet.parent.children.find(m=>m.material?.color.getHex()===0x384150)
 if(gaiter){gaiter.scale.set(.80,.98,.70);gaiter.position.z=.017}
 helmet.scale.set(.658,.809,.703)
 helmet.position.set(0,.659,-.031)
 fitHelmet(mount)
 fitEquipment(mount)
}
