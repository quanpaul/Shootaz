import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){return n(s.startsWith('./')&&!/\.\w+$/.test(s)?s+'.ts':s,c)}});
