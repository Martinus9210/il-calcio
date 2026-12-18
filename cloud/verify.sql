begin;
do $$declare a bigint; b bigint; k uuid:=gen_random_uuid(); collision boolean:=false; begin
insert into il_calcio.courts(id,name,price,start_hour,end_hour) values(-101,'Test',20000,9,24);
insert into il_calcio.contacts(id,label) values(-101,'Test');
a:=il_calcio.book_shared(-101,-101,'2099-06-02 21:00-03','web',k);
if a<>il_calcio.book_shared(-101,-101,'2099-06-02 21:00-03','web',k) then raise exception 'Duplicate'; end if;
begin
b:=il_calcio.book_shared(-101,-101,'2099-06-02 21:00-03','whatsapp',gen_random_uuid());
exception when exclusion_violation then collision:=true;end;
if not collision then raise exception 'Overlap';end if;
update il_calcio.turns set canceled=true where id=a;
b:=il_calcio.book_shared(-101,-101,'2099-06-02 21:00-03','whatsapp',gen_random_uuid());
insert into il_calcio.payments(turn_id,amount) values(b,20000);
if not exists(select from il_calcio.shared_agenda where id=b and balance=0 and paid=20000) then raise exception 'Balance';end if;
end$$;
rollback;
