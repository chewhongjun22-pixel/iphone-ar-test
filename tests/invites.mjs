import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeInvite} from '../public/js/invite.js';

test('native invites contain only the private host, port and room',()=>{
  for(const host of ['10.2.3.4','172.16.0.1','172.31.255.254','192.168.1.20','flight-desk.local']) {
    const raw=nativeInvite('http://'+host+':8080/?operator=leave-out#hidden','BAY27');
    assert.equal(raw,'skyport-bay://join?host='+host+':8080&room=BAY27');
    const joined=new URL(raw);
    assert.equal(joined.searchParams.get('host'),host+':8080');
    assert.deepEqual([...joined.searchParams.keys()],['host','room']);
  }
  assert.equal(nativeInvite('http://10.0.1.4','BAY-1'),'skyport-bay://join?host=10.0.1.4:80&room=BAY-1');
});

test('hide installed app shortcut for invalid or unsupported addresses',()=>{
  for(const addr of ['https://10.1.2.3','http://localhost','http://127.0.0.1','http://[::1]',
    'http://172.15.0.1','http://172.32.0.1','http://192.169.1.20','http://event.example',
    'http://10.1.2.3.example','http://user@10.2.3.4','http://10.2.3.4:0','file:///app.html'])
    assert.equal(nativeInvite(addr,'BAY27'),'',addr);
  for(const room of ['','BAY27&key=A','BAY*27','bay','BAY-123456789'])
    assert.equal(nativeInvite('http://192.168.1.20:8080',room),'');
});
