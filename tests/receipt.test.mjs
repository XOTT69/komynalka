import test from 'node:test';
import assert from 'node:assert/strict';
import '../receipt.js';
const {parse,amount}=globalThis.ReceiptScan;
test('bill fields ignore unrelated account, date and commission',()=>{
 const data=parse('Дата 12.03.2026\nПостачальник: ТОВ «Вода» ЄДРПОУ 12345678\nЗа лютий 2026 року\nДо сплати: 1 233,50 грн\nКомісія: 2,00');
 assert.deepEqual(data,{amount:'1233,50',provider:'ТОВ «Вода»',period:'2026-02',ambiguous:false});
});
test('missing and conflicting bill fields require manual review',()=>{
 const data=parse('Період 2025-12\nПеріод 01.2026\nДо оплати 99\nДо оплати 205\nОтримувач: Вода\nОтримувач: Газ');
 assert.deepEqual(data,{amount:'',provider:'',period:'',ambiguous:true});
 assert.equal(parse('Сплачено 555,55 ₴\nДата платежу 12.12.2026').period,'');
 assert.equal(parse('Розрахунковий період: 02/2026\nСума платежу: 40.00').period,'2026-02');
 for(const invalid of ['-1','0','100 USD','12,333','12.30.99'])assert.equal(amount(invalid),'');
});
