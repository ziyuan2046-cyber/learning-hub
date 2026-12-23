import {test} from 'node:test';import assert from 'node:assert/strict';
import {createPin,pinFromText} from './short-pair.mjs';
test('generates exactly six ASCII digits without punctuation, and keeps leading zeros',()=>{
 for(let i=0;i<100;i++)assert.match(createPin(),/^[0-9]{6}$/);
 assert.equal(pinFromText(' 001234\n'),'001234');assert.equal(pinFromText('００１２３４'),'001234');
 for(const input of ['123','1234567','12-3456','123 456','code:123456',''])assert.equal(pinFromText(input),null);
});
