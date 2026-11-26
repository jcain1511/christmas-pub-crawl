-- Only Pluckley and Marden people join the first train (both tours).
update public.crawl_connections
   set also_board_at = coalesce((
         select jsonb_agg(x)
           from jsonb_array_elements(also_board_at) x
          where x->>'crs' in ('PLC', 'MRN')
       ), '[]'::jsonb)
 where jsonb_array_length(also_board_at) > 0;
