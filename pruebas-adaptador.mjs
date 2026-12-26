import test from 'node:test';
import {existsSync} from 'node:fs';
import {adaptador,carpetaAdaptador} from './control.mjs';

// Si la instalación existe pero está rota, la importación debe fallar.
const instalado=existsSync(carpetaAdaptador);
export const {PhecdaController}=instalado?await adaptador():{};
export const conAdaptador=instalado?test:(nombre,fn)=>test(nombre,{skip:'Falta el adaptador local phecda-laser.'},fn);
