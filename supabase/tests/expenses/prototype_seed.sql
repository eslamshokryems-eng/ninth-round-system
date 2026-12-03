-- LOCAL ONLY sample data for the Expenses prototype review (throw-away databases; never Production).
-- LOCAL throw-away DB only: sample members through the app's own RPC, as the local Super Admin
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aea7db27-3aaa-4701-aed2-f1b49127bdda"}',false);
select public.register_membership('11111111-1111-1111-1111-111111111111', v.n, v.ph, v.g::gender, null, null, t.id, v.r, v.p, 0, current_date - v.ago, v.pm::membership_payment_method, null, null, null, null, null, null, null, null, null)
from (values ('Omar Khaled','01020000001','male','R-1001',1200,'cash',3,'One Month'),
             ('Salma Adel','01020000002','female','R-1002',3200,'visa',20,'Three Months'),
             ('Youssef Nabil','01020000003','male','R-1003',1200,'instapay',27,'One Month'),
             ('Mariam Hany','01020000004','female','R-1004',5800,'cash',60,'Six Months'),
             ('Karim Fathy','01020000005','male','R-1005',1200,'vodafone_cash',40,'One Month'),
             ('Nour Samir','01020000006','female','R-1006',9900,'visa',10,'Annual')) v(n,ph,g,r,p,pm,ago,tn)
join public.membership_types t on t.name = v.tn;

-- LOCAL throw-away DB (ninth_ui_dbg) ONLY. Realistic sample expenses for visual review, created through the real RPCs.
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaa0001-0000-4000-8000-000000000001"}',false);  -- Nasr branch manager
create temp table seed(d date, cat text, descr text, amt numeric, pm text, vendor text, final text);
insert into seed values
 ('2026-11-01','Rent','November rent — Nasr City branch',45000,'bank_transfer','Al Nour Properties','paid'),
 ('2026-11-03','Utilities (Electricity, Water, Internet)','Electricity bill — October',6850,'instapay','North Cairo Electricity','paid'),
 ('2026-11-05','Salaries','Coaches salaries — November (part 1)',38000,'bank_transfer',null,'paid'),
 ('2026-11-08','Cleaning and Supplies','Cleaning supplies and towels',2350,'cash','Clean Pro Supplies','paid'),
 ('2026-11-11','Maintenance and Repairs','Treadmill belt replacement',4200,'cash','FitFix Egypt','paid'),
 ('2026-11-14','Marketing and Advertising','Instagram ads — November campaign',9500,'card','Meta Platforms','paid'),
 ('2026-11-18','Software and Subscriptions','Accounting software subscription',1450,'card','Zoho','paid'),
 ('2026-11-21','Equipment','Boxing gloves (12 pairs)',7800,'instapay','Sports Gear Co.','paid'),
 ('2026-11-24','Transportation','Equipment delivery to branch',650,'cash',null,'paid'),
 ('2026-11-27','Utilities (Electricity, Water, Internet)','Internet — fiber line',1200,'vodafone_cash','WE','paid'),
 ('2026-11-29','Other Expenses','Team dinner — monthly targets',3100,'card','Zooba','cancelled'),
 ('2026-12-01','Rent','December rent — Nasr City branch',45000,'bank_transfer','Al Nour Properties','paid'),
 ('2026-12-01','Salaries','Reception staff salaries — December',22000,'bank_transfer',null,'approved'),
 ('2026-12-02','Utilities (Electricity, Water, Internet)','Electricity bill — November',7320,'instapay','North Cairo Electricity','paid'),
 ('2026-12-02','Marketing and Advertising','Flyers and roll-up banners',2900,'cash','PrintHub','paid'),
 ('2026-12-02','Cleaning and Supplies','Disinfectant and mop refills',980,'cash','Clean Pro Supplies','pending'),
 ('2026-12-03','Maintenance and Repairs','AC service — main hall',3600,'cash','CoolAir Services','pending'),
 ('2026-12-03','Equipment','Heavy bag chains and hooks',1850,'instapay','Sports Gear Co.','pending'),
 ('2026-12-03','Software and Subscriptions','SMS reminders package',750,'card','Victory Link','rejected'),
 ('2026-12-03','Transportation','Fuel — branch car',800,'cash',null,'approved');
do $$ declare r record; e public.expenses; begin
  for r in select * from seed order by d loop
    e := public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories where name = r.cat),
           r.d, r.descr, r.amt, r.pm, r.vendor, null, null, null, null, r.final = 'paid');
    if r.final = 'approved' then perform public.approve_expense(e.id);
    elsif r.final = 'rejected' then perform public.reject_expense(e.id, 'Duplicate of an existing subscription');
    elsif r.final = 'cancelled' then perform public.cancel_expense(e.id, 'Paid personally by the manager, not the branch');
    end if;
  end loop; end $$;
select status, count(*), sum(amount) from public.expenses where branch_id='11111111-1111-1111-1111-111111111111' group by 1 order by 1;
