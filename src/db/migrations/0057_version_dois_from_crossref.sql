-- 201 OSF-era versions whose page showed the preprint's plain DOI (or none)
-- where Crossref has the version's own _v<n> DOI: they show their own. Made by
-- `pnpm redeposit plan` (tools/redeposit) from the 2026-12-03 bulk files and Crossref's 2026-12-10
-- listing; made again from the production export before it ships.
UPDATE preprint_versions SET doi = '10.31234/osf.io/25fs4_v1', updated_at = datetime('now') WHERE preprint_id = '25fs4' AND version = 1 AND doi IS '10.31234/osf.io/25fs4';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/25qsu_v1', updated_at = datetime('now') WHERE preprint_id = '25qsu' AND version = 1 AND doi IS '10.31234/osf.io/25qsu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/28js3_v1', updated_at = datetime('now') WHERE preprint_id = '28js3' AND version = 1 AND doi IS '10.31234/osf.io/28js3';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/29jyq_v2', updated_at = datetime('now') WHERE preprint_id = '29jyq' AND version = 2 AND doi IS '10.31234/osf.io/29jyq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/29muj_v1', updated_at = datetime('now') WHERE preprint_id = '29muj' AND version = 1 AND doi IS '10.31234/osf.io/29muj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/2cvk7_v1', updated_at = datetime('now') WHERE preprint_id = '2cvk7' AND version = 1 AND doi IS '10.31234/osf.io/2cvk7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/2ewqc_v2', updated_at = datetime('now') WHERE preprint_id = '2ewqc' AND version = 2 AND doi IS '10.31234/osf.io/2ewqc';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/2ucfj_v4', updated_at = datetime('now') WHERE preprint_id = '2ucfj' AND version = 4 AND doi IS '10.31234/osf.io/2ucfj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/2w3py_v1', updated_at = datetime('now') WHERE preprint_id = '2w3py' AND version = 1 AND doi IS '10.31234/osf.io/2w3py';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/2y5tv_v1', updated_at = datetime('now') WHERE preprint_id = '2y5tv' AND version = 1 AND doi IS '10.31234/osf.io/2y5tv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/37a9q_v1', updated_at = datetime('now') WHERE preprint_id = '37a9q' AND version = 1 AND doi IS '10.31234/osf.io/37a9q';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/3crua_v2', updated_at = datetime('now') WHERE preprint_id = '3crua' AND version = 2 AND doi IS '10.31234/osf.io/3crua';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/3ds26_v1', updated_at = datetime('now') WHERE preprint_id = '3ds26' AND version = 1 AND doi IS '10.31234/osf.io/3ds26';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/3gbj6_v1', updated_at = datetime('now') WHERE preprint_id = '3gbj6' AND version = 1 AND doi IS '10.31234/osf.io/3gbj6';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/3jrze_v1', updated_at = datetime('now') WHERE preprint_id = '3jrze' AND version = 1 AND doi IS '10.31234/osf.io/3jrze';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/3mfcu_v1', updated_at = datetime('now') WHERE preprint_id = '3mfcu' AND version = 1 AND doi IS '10.31234/osf.io/3mfcu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/486fh_v1', updated_at = datetime('now') WHERE preprint_id = '486fh' AND version = 1 AND doi IS '10.31234/osf.io/486fh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/48xmv_v3', updated_at = datetime('now') WHERE preprint_id = '48xmv' AND version = 3 AND doi IS '10.31234/osf.io/48xmv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4b2gk_v1', updated_at = datetime('now') WHERE preprint_id = '4b2gk' AND version = 1 AND doi IS '10.31234/osf.io/4b2gk';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4cv6x_v1', updated_at = datetime('now') WHERE preprint_id = '4cv6x' AND version = 1 AND doi IS '10.31234/osf.io/4cv6x';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4fcz2_v2', updated_at = datetime('now') WHERE preprint_id = '4fcz2' AND version = 2 AND doi IS '10.31234/osf.io/4fcz2';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4g9ux_v1', updated_at = datetime('now') WHERE preprint_id = '4g9ux' AND version = 1 AND doi IS '10.31234/osf.io/4g9ux';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4h2g7_v3', updated_at = datetime('now') WHERE preprint_id = '4h2g7' AND version = 3 AND doi IS '10.31234/osf.io/4h2g7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/4nmxh_v1', updated_at = datetime('now') WHERE preprint_id = '4nmxh' AND version = 1 AND doi IS '10.31234/osf.io/4nmxh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/52jyr_v2', updated_at = datetime('now') WHERE preprint_id = '52jyr' AND version = 2 AND doi IS '10.31234/osf.io/52jyr';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/53y2r_v1', updated_at = datetime('now') WHERE preprint_id = '53y2r' AND version = 1 AND doi IS '10.31234/osf.io/53y2r';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/59fnw_v1', updated_at = datetime('now') WHERE preprint_id = '59fnw' AND version = 1 AND doi IS '10.31234/osf.io/59fnw';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/5b7hq_v2', updated_at = datetime('now') WHERE preprint_id = '5b7hq' AND version = 2 AND doi IS '10.31234/osf.io/5b7hq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/5rpg2_v1', updated_at = datetime('now') WHERE preprint_id = '5rpg2' AND version = 1 AND doi IS '10.31234/osf.io/5rpg2';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/5sw6m_v1', updated_at = datetime('now') WHERE preprint_id = '5sw6m' AND version = 1 AND doi IS '10.31234/osf.io/5sw6m';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/5v8dh_v1', updated_at = datetime('now') WHERE preprint_id = '5v8dh' AND version = 1 AND doi IS '10.31234/osf.io/5v8dh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/5vmfu_v1', updated_at = datetime('now') WHERE preprint_id = '5vmfu' AND version = 1 AND doi IS '10.31234/osf.io/5vmfu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/632tm_v1', updated_at = datetime('now') WHERE preprint_id = '632tm' AND version = 1 AND doi IS '10.31234/osf.io/632tm';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/69z47_v2', updated_at = datetime('now') WHERE preprint_id = '69z47' AND version = 2 AND doi IS '10.31234/osf.io/69z47';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6egrh_v2', updated_at = datetime('now') WHERE preprint_id = '6egrh' AND version = 2 AND doi IS '10.31234/osf.io/6egrh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6fd2y_v1', updated_at = datetime('now') WHERE preprint_id = '6fd2y' AND version = 1 AND doi IS '10.31234/osf.io/6fd2y';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6ng2k_v1', updated_at = datetime('now') WHERE preprint_id = '6ng2k' AND version = 1 AND doi IS '10.31234/osf.io/6ng2k';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6nzvt_v1', updated_at = datetime('now') WHERE preprint_id = '6nzvt' AND version = 1 AND doi IS '10.31234/osf.io/6nzvt';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6uwvg_v1', updated_at = datetime('now') WHERE preprint_id = '6uwvg' AND version = 1 AND doi IS '10.31234/osf.io/6uwvg';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6uwyn_v1', updated_at = datetime('now') WHERE preprint_id = '6uwyn' AND version = 1 AND doi IS '10.31234/osf.io/6uwyn';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/6y5ve_v1', updated_at = datetime('now') WHERE preprint_id = '6y5ve' AND version = 1 AND doi IS '10.31234/osf.io/6y5ve';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/7v39p_v1', updated_at = datetime('now') WHERE preprint_id = '7v39p' AND version = 1 AND doi IS '10.31234/osf.io/7v39p';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/7zng6_v1', updated_at = datetime('now') WHERE preprint_id = '7zng6' AND version = 1 AND doi IS '10.31234/osf.io/7zng6';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/83ch4_v1', updated_at = datetime('now') WHERE preprint_id = '83ch4' AND version = 1 AND doi IS '10.31234/osf.io/83ch4';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/8hknv_v1', updated_at = datetime('now') WHERE preprint_id = '8hknv' AND version = 1 AND doi IS '10.31234/osf.io/8hknv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/8k3wb_v1', updated_at = datetime('now') WHERE preprint_id = '8k3wb' AND version = 1 AND doi IS '10.31234/osf.io/8k3wb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/8sjx7_v2', updated_at = datetime('now') WHERE preprint_id = '8sjx7' AND version = 2 AND doi IS '10.31234/osf.io/8sjx7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/8xqpa_v1', updated_at = datetime('now') WHERE preprint_id = '8xqpa' AND version = 1 AND doi IS '10.31234/osf.io/8xqpa';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/98d36_v1', updated_at = datetime('now') WHERE preprint_id = '98d36' AND version = 1 AND doi IS '10.31234/osf.io/98d36';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/9nu32_v1', updated_at = datetime('now') WHERE preprint_id = '9nu32' AND version = 1 AND doi IS '10.31234/osf.io/9nu32';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/9zsb7_v1', updated_at = datetime('now') WHERE preprint_id = '9zsb7' AND version = 1 AND doi IS '10.31234/osf.io/9zsb7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/a4p6t_v1', updated_at = datetime('now') WHERE preprint_id = 'a4p6t' AND version = 1 AND doi IS '10.31234/osf.io/a4p6t';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/anjkm_v1', updated_at = datetime('now') WHERE preprint_id = 'anjkm' AND version = 1 AND doi IS '10.31234/osf.io/anjkm';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/arpyq_v2', updated_at = datetime('now') WHERE preprint_id = 'arpyq' AND version = 2 AND doi IS '10.31234/osf.io/arpyq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/b79e4_v1', updated_at = datetime('now') WHERE preprint_id = 'b79e4' AND version = 1 AND doi IS '10.31234/osf.io/b79e4';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/b8w39_v2', updated_at = datetime('now') WHERE preprint_id = 'b8w39' AND version = 2 AND doi IS '10.31234/osf.io/b8w39';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bceg9_v1', updated_at = datetime('now') WHERE preprint_id = 'bceg9' AND version = 1 AND doi IS '10.31234/osf.io/bceg9';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bdwyh_v1', updated_at = datetime('now') WHERE preprint_id = 'bdwyh' AND version = 1 AND doi IS '10.31234/osf.io/bdwyh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bsuaf_v1', updated_at = datetime('now') WHERE preprint_id = 'bsuaf' AND version = 1 AND doi IS '10.31234/osf.io/bsuaf';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bv9h3_v6', updated_at = datetime('now') WHERE preprint_id = 'bv9h3' AND version = 6 AND doi IS '10.31234/osf.io/bv9h3';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bwhtu_v2', updated_at = datetime('now') WHERE preprint_id = 'bwhtu' AND version = 2 AND doi IS '10.31234/osf.io/bwhtu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/byz5g_v1', updated_at = datetime('now') WHERE preprint_id = 'byz5g' AND version = 1 AND doi IS '10.31234/osf.io/byz5g';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/bzhn4_v1', updated_at = datetime('now') WHERE preprint_id = 'bzhn4' AND version = 1 AND doi IS '10.31234/osf.io/bzhn4';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/c2ytb_v2', updated_at = datetime('now') WHERE preprint_id = 'c2ytb' AND version = 2 AND doi IS '10.31234/osf.io/c2ytb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/czfds_v1', updated_at = datetime('now') WHERE preprint_id = 'czfds' AND version = 1 AND doi IS '10.31234/osf.io/czfds';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/d2cbg_v2', updated_at = datetime('now') WHERE preprint_id = 'd2cbg' AND version = 2 AND doi IS '10.31234/osf.io/d2cbg';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/dkgp6_v1', updated_at = datetime('now') WHERE preprint_id = 'dkgp6' AND version = 1 AND doi IS '10.31234/osf.io/dkgp6';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/dpuya_v1', updated_at = datetime('now') WHERE preprint_id = 'dpuya' AND version = 1 AND doi IS '10.31234/osf.io/dpuya';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/dx2er_v1', updated_at = datetime('now') WHERE preprint_id = 'dx2er' AND version = 1 AND doi IS '10.31234/osf.io/dx2er';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/e4g3q_v1', updated_at = datetime('now') WHERE preprint_id = 'e4g3q' AND version = 1 AND doi IS '10.31234/osf.io/e4g3q';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/eczgp_v1', updated_at = datetime('now') WHERE preprint_id = 'eczgp' AND version = 1 AND doi IS '10.31234/osf.io/eczgp';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ektvj_v1', updated_at = datetime('now') WHERE preprint_id = 'ektvj' AND version = 1 AND doi IS '10.31234/osf.io/ektvj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/esu9z_v3', updated_at = datetime('now') WHERE preprint_id = 'esu9z' AND version = 3 AND doi IS '10.31234/osf.io/esu9z';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/evz8s_v1', updated_at = datetime('now') WHERE preprint_id = 'evz8s' AND version = 1 AND doi IS '10.31234/osf.io/evz8s';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/exgvu_v1', updated_at = datetime('now') WHERE preprint_id = 'exgvu' AND version = 1 AND doi IS '10.31234/osf.io/exgvu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ez3tn_v1', updated_at = datetime('now') WHERE preprint_id = 'ez3tn' AND version = 1 AND doi IS '10.31234/osf.io/ez3tn';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/fbu6k_v1', updated_at = datetime('now') WHERE preprint_id = 'fbu6k' AND version = 1 AND doi IS '10.31234/osf.io/fbu6k';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/fhsjm_v1', updated_at = datetime('now') WHERE preprint_id = 'fhsjm' AND version = 1 AND doi IS '10.31234/osf.io/fhsjm';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/fsehy_v1', updated_at = datetime('now') WHERE preprint_id = 'fsehy' AND version = 1 AND doi IS '10.31234/osf.io/fsehy';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/g29xy_v1', updated_at = datetime('now') WHERE preprint_id = 'g29xy' AND version = 1 AND doi IS '10.31234/osf.io/g29xy';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/g6894_v1', updated_at = datetime('now') WHERE preprint_id = 'g6894' AND version = 1 AND doi IS '10.31234/osf.io/g6894';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/gdc2z_v2', updated_at = datetime('now') WHERE preprint_id = 'gdc2z' AND version = 2 AND doi IS '10.31234/osf.io/gdc2z';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/gjucy_v2', updated_at = datetime('now') WHERE preprint_id = 'gjucy' AND version = 2 AND doi IS '10.31234/osf.io/gjucy';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/gqtmk_v2', updated_at = datetime('now') WHERE preprint_id = 'gqtmk' AND version = 2 AND doi IS '10.31234/osf.io/gqtmk';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/h368x_v2', updated_at = datetime('now') WHERE preprint_id = 'h368x' AND version = 2 AND doi IS '10.31234/osf.io/h368x';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hb8y6_v1', updated_at = datetime('now') WHERE preprint_id = 'hb8y6' AND version = 1 AND doi IS '10.31234/osf.io/hb8y6';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hm46n_v2', updated_at = datetime('now') WHERE preprint_id = 'hm46n' AND version = 2 AND doi IS '10.31234/osf.io/hm46n';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hm6jn_v1', updated_at = datetime('now') WHERE preprint_id = 'hm6jn' AND version = 1 AND doi IS '10.31234/osf.io/hm6jn';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hqsta_v1', updated_at = datetime('now') WHERE preprint_id = 'hqsta' AND version = 1 AND doi IS '10.31234/osf.io/hqsta';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hs5nx_v1', updated_at = datetime('now') WHERE preprint_id = 'hs5nx' AND version = 1 AND doi IS '10.31234/osf.io/hs5nx';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hs6tb_v2', updated_at = datetime('now') WHERE preprint_id = 'hs6tb' AND version = 2 AND doi IS '10.31234/osf.io/hs6tb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hty6s_v1', updated_at = datetime('now') WHERE preprint_id = 'hty6s' AND version = 1 AND doi IS '10.31234/osf.io/hty6s';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/hz5t2_v1', updated_at = datetime('now') WHERE preprint_id = 'hz5t2' AND version = 1 AND doi IS '10.31234/osf.io/hz5t2';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j5vdp_v1', updated_at = datetime('now') WHERE preprint_id = 'j5vdp' AND version = 1 AND doi IS '10.31234/osf.io/j5vdp';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j5x7g_v1', updated_at = datetime('now') WHERE preprint_id = 'j5x7g' AND version = 1 AND doi IS '10.31234/osf.io/j5x7g';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j63qd_v1', updated_at = datetime('now') WHERE preprint_id = 'j63qd' AND version = 1 AND doi IS '10.31234/osf.io/j63qd';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j74mw_v1', updated_at = datetime('now') WHERE preprint_id = 'j74mw' AND version = 1 AND doi IS '10.31234/osf.io/j74mw';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j7gkd_v2', updated_at = datetime('now') WHERE preprint_id = 'j7gkd' AND version = 2 AND doi IS '10.31234/osf.io/j7gkd';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/j9gbx_v2', updated_at = datetime('now') WHERE preprint_id = 'j9gbx' AND version = 2 AND doi IS '10.31234/osf.io/j9gbx';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/jf26v_v2', updated_at = datetime('now') WHERE preprint_id = 'jf26v' AND version = 2 AND doi IS '10.31234/osf.io/jf26v';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/jng4f_v1', updated_at = datetime('now') WHERE preprint_id = 'jng4f' AND version = 1 AND doi IS '10.31234/osf.io/jng4f';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/jr493_v2', updated_at = datetime('now') WHERE preprint_id = 'jr493' AND version = 2 AND doi IS '10.31234/osf.io/jr493';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/jrhs3_v2', updated_at = datetime('now') WHERE preprint_id = 'jrhs3' AND version = 2 AND doi IS '10.31234/osf.io/jrhs3';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/jvx68_v2', updated_at = datetime('now') WHERE preprint_id = 'jvx68' AND version = 2 AND doi IS '10.31234/osf.io/jvx68';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/k75br_v2', updated_at = datetime('now') WHERE preprint_id = 'k75br' AND version = 2 AND doi IS '10.31234/osf.io/k75br';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/kht4d_v1', updated_at = datetime('now') WHERE preprint_id = 'kht4d' AND version = 1 AND doi IS '10.31234/osf.io/kht4d';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/khxe5_v1', updated_at = datetime('now') WHERE preprint_id = 'khxe5' AND version = 1 AND doi IS '10.31234/osf.io/khxe5';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ksqb4_v1', updated_at = datetime('now') WHERE preprint_id = 'ksqb4' AND version = 1 AND doi IS '10.31234/osf.io/ksqb4';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/m4c7f_v1', updated_at = datetime('now') WHERE preprint_id = 'm4c7f' AND version = 1 AND doi IS '10.31234/osf.io/m4c7f';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mj7bx_v2', updated_at = datetime('now') WHERE preprint_id = 'mj7bx' AND version = 2 AND doi IS '10.31234/osf.io/mj7bx';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mky9j_v1', updated_at = datetime('now') WHERE preprint_id = 'mky9j' AND version = 1 AND doi IS '10.31234/osf.io/mky9j';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mqa5u_v1', updated_at = datetime('now') WHERE preprint_id = 'mqa5u' AND version = 1 AND doi IS '10.31234/osf.io/mqa5u';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mtprn_v1', updated_at = datetime('now') WHERE preprint_id = 'mtprn' AND version = 1 AND doi IS '10.31234/osf.io/mtprn';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mvd96_v1', updated_at = datetime('now') WHERE preprint_id = 'mvd96' AND version = 1 AND doi IS '10.31234/osf.io/mvd96';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mwfah_v1', updated_at = datetime('now') WHERE preprint_id = 'mwfah' AND version = 1 AND doi IS '10.31234/osf.io/mwfah';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mx7rb_v1', updated_at = datetime('now') WHERE preprint_id = 'mx7rb' AND version = 1 AND doi IS '10.31234/osf.io/mx7rb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/mzdf7_v2', updated_at = datetime('now') WHERE preprint_id = 'mzdf7' AND version = 2 AND doi IS '10.31234/osf.io/mzdf7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/n2mt5_v1', updated_at = datetime('now') WHERE preprint_id = 'n2mt5' AND version = 1 AND doi IS '10.31234/osf.io/n2mt5';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/n8yek_v1', updated_at = datetime('now') WHERE preprint_id = 'n8yek' AND version = 1 AND doi IS '10.31234/osf.io/n8yek';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ne6w2_v2', updated_at = datetime('now') WHERE preprint_id = 'ne6w2' AND version = 2 AND doi IS '10.31234/osf.io/ne6w2';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/np9fd_v1', updated_at = datetime('now') WHERE preprint_id = 'np9fd' AND version = 1 AND doi IS '10.31234/osf.io/np9fd';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/npk6r_v1', updated_at = datetime('now') WHERE preprint_id = 'npk6r' AND version = 1 AND doi IS '10.31234/osf.io/npk6r';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/nt85m_v1', updated_at = datetime('now') WHERE preprint_id = 'nt85m' AND version = 1 AND doi IS '10.31234/osf.io/nt85m';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ny5q8_v1', updated_at = datetime('now') WHERE preprint_id = 'ny5q8' AND version = 1 AND doi IS '10.31234/osf.io/ny5q8';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/p8yb3_v3', updated_at = datetime('now') WHERE preprint_id = 'p8yb3' AND version = 3 AND doi IS '10.31234/osf.io/p8yb3';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/pb7mz_v1', updated_at = datetime('now') WHERE preprint_id = 'pb7mz' AND version = 1 AND doi IS '10.31234/osf.io/pb7mz';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/puhqj_v1', updated_at = datetime('now') WHERE preprint_id = 'puhqj' AND version = 1 AND doi IS '10.31234/osf.io/puhqj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/pvxzy_v1', updated_at = datetime('now') WHERE preprint_id = 'pvxzy' AND version = 1 AND doi IS '10.31234/osf.io/pvxzy';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/q2a5u_v1', updated_at = datetime('now') WHERE preprint_id = 'q2a5u' AND version = 1 AND doi IS '10.31234/osf.io/q2a5u';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/q57fm_v1', updated_at = datetime('now') WHERE preprint_id = 'q57fm' AND version = 1 AND doi IS '10.31234/osf.io/q57fm';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qhme6_v1', updated_at = datetime('now') WHERE preprint_id = 'qhme6' AND version = 1 AND doi IS '10.31234/osf.io/qhme6';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qjf7m_v1', updated_at = datetime('now') WHERE preprint_id = 'qjf7m' AND version = 1 AND doi IS '10.31234/osf.io/qjf7m';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qjk7u_v1', updated_at = datetime('now') WHERE preprint_id = 'qjk7u' AND version = 1 AND doi IS '10.31234/osf.io/qjk7u';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qk9j7_v1', updated_at = datetime('now') WHERE preprint_id = 'qk9j7' AND version = 1 AND doi IS '10.31234/osf.io/qk9j7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qkr2n_v2', updated_at = datetime('now') WHERE preprint_id = 'qkr2n' AND version = 2 AND doi IS '10.31234/osf.io/qkr2n';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qkr2n_v3', updated_at = datetime('now') WHERE preprint_id = 'qkr2n' AND version = 3 AND doi IS '10.31234/osf.io/qkr2n';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qkycj_v1', updated_at = datetime('now') WHERE preprint_id = 'qkycj' AND version = 1 AND doi IS '10.31234/osf.io/qkycj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qsg6u_v1', updated_at = datetime('now') WHERE preprint_id = 'qsg6u' AND version = 1 AND doi IS '10.31234/osf.io/qsg6u';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/qymwh_v2', updated_at = datetime('now') WHERE preprint_id = 'qymwh' AND version = 2 AND doi IS '10.31234/osf.io/qymwh';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/r3znw_v1', updated_at = datetime('now') WHERE preprint_id = 'r3znw' AND version = 1 AND doi IS '10.31234/osf.io/r3znw';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rewtq_v1', updated_at = datetime('now') WHERE preprint_id = 'rewtq' AND version = 1 AND doi IS '10.31234/osf.io/rewtq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rfwyx_v1', updated_at = datetime('now') WHERE preprint_id = 'rfwyx' AND version = 1 AND doi IS '10.31234/osf.io/rfwyx';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rgyfv_v3', updated_at = datetime('now') WHERE preprint_id = 'rgyfv' AND version = 3 AND doi IS '10.31234/osf.io/rgyfv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rju4v_v1', updated_at = datetime('now') WHERE preprint_id = 'rju4v' AND version = 1 AND doi IS '10.31234/osf.io/rju4v';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rph6d_v1', updated_at = datetime('now') WHERE preprint_id = 'rph6d' AND version = 1 AND doi IS '10.31234/osf.io/rph6d';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rtphw_v1', updated_at = datetime('now') WHERE preprint_id = 'rtphw' AND version = 1 AND doi IS '10.31234/osf.io/rtphw';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/rxv94_v1', updated_at = datetime('now') WHERE preprint_id = 'rxv94' AND version = 1 AND doi IS '10.31234/osf.io/rxv94';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/sfdcr_v2', updated_at = datetime('now') WHERE preprint_id = 'sfdcr' AND version = 2 AND doi IS '10.31234/osf.io/sfdcr';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/sgfhv_v1', updated_at = datetime('now') WHERE preprint_id = 'sgfhv' AND version = 1 AND doi IS '10.31234/osf.io/sgfhv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/sn27w_v1', updated_at = datetime('now') WHERE preprint_id = 'sn27w' AND version = 1 AND doi IS '10.31234/osf.io/sn27w';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/spd78_v1', updated_at = datetime('now') WHERE preprint_id = 'spd78' AND version = 1 AND doi IS '10.31234/osf.io/spd78';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/srmx7_v1', updated_at = datetime('now') WHERE preprint_id = 'srmx7' AND version = 1 AND doi IS '10.31234/osf.io/srmx7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/stk9w_v1', updated_at = datetime('now') WHERE preprint_id = 'stk9w' AND version = 1 AND doi IS '10.31234/osf.io/stk9w';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/t6xqk_v2', updated_at = datetime('now') WHERE preprint_id = 't6xqk' AND version = 2 AND doi IS '10.31234/osf.io/t6xqk';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tbkqd_v2', updated_at = datetime('now') WHERE preprint_id = 'tbkqd' AND version = 2 AND doi IS '10.31234/osf.io/tbkqd';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tbm82_v1', updated_at = datetime('now') WHERE preprint_id = 'tbm82' AND version = 1 AND doi IS '10.31234/osf.io/tbm82';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tf5m8_v1', updated_at = datetime('now') WHERE preprint_id = 'tf5m8' AND version = 1 AND doi IS '10.31234/osf.io/tf5m8';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tjgev_v2', updated_at = datetime('now') WHERE preprint_id = 'tjgev' AND version = 2 AND doi IS '10.31234/osf.io/tjgev';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tk6qe_v1', updated_at = datetime('now') WHERE preprint_id = 'tk6qe' AND version = 1 AND doi IS '10.31234/osf.io/tk6qe';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/tks9m_v1', updated_at = datetime('now') WHERE preprint_id = 'tks9m' AND version = 1 AND doi IS '10.31234/osf.io/tks9m';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ty68s_v4', updated_at = datetime('now') WHERE preprint_id = 'ty68s' AND version = 4 AND doi IS NULL;
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/u7f5v_v1', updated_at = datetime('now') WHERE preprint_id = 'u7f5v' AND version = 1 AND doi IS '10.31234/osf.io/u7f5v';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/umnyp_v2', updated_at = datetime('now') WHERE preprint_id = 'umnyp' AND version = 2 AND doi IS '10.31234/osf.io/umnyp';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/up6c8_v1', updated_at = datetime('now') WHERE preprint_id = 'up6c8' AND version = 1 AND doi IS '10.31234/osf.io/up6c8';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/urhq7_v1', updated_at = datetime('now') WHERE preprint_id = 'urhq7' AND version = 1 AND doi IS '10.31234/osf.io/urhq7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/uzcx5_v1', updated_at = datetime('now') WHERE preprint_id = 'uzcx5' AND version = 1 AND doi IS '10.31234/osf.io/uzcx5';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/v5cxy_v1', updated_at = datetime('now') WHERE preprint_id = 'v5cxy' AND version = 1 AND doi IS '10.31234/osf.io/v5cxy';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/v5zyt_v1', updated_at = datetime('now') WHERE preprint_id = 'v5zyt' AND version = 1 AND doi IS '10.31234/osf.io/v5zyt';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/v8nyt_v1', updated_at = datetime('now') WHERE preprint_id = 'v8nyt' AND version = 1 AND doi IS '10.31234/osf.io/v8nyt';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/v9ygq_v1', updated_at = datetime('now') WHERE preprint_id = 'v9ygq' AND version = 1 AND doi IS '10.31234/osf.io/v9ygq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/va2zn_v1', updated_at = datetime('now') WHERE preprint_id = 'va2zn' AND version = 1 AND doi IS '10.31234/osf.io/va2zn';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/vfx7b_v1', updated_at = datetime('now') WHERE preprint_id = 'vfx7b' AND version = 1 AND doi IS '10.31234/osf.io/vfx7b';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/vu2k3_v1', updated_at = datetime('now') WHERE preprint_id = 'vu2k3' AND version = 1 AND doi IS '10.31234/osf.io/vu2k3';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/w9cvx_v1', updated_at = datetime('now') WHERE preprint_id = 'w9cvx' AND version = 1 AND doi IS '10.31234/osf.io/w9cvx';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/whq9p_v1', updated_at = datetime('now') WHERE preprint_id = 'whq9p' AND version = 1 AND doi IS '10.31234/osf.io/whq9p';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/wrdhq_v1', updated_at = datetime('now') WHERE preprint_id = 'wrdhq' AND version = 1 AND doi IS '10.31234/osf.io/wrdhq';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/wvsrc_v1', updated_at = datetime('now') WHERE preprint_id = 'wvsrc' AND version = 1 AND doi IS '10.31234/osf.io/wvsrc';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/x5te2_v2', updated_at = datetime('now') WHERE preprint_id = 'x5te2' AND version = 2 AND doi IS '10.31234/osf.io/x5te2';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xbaq8_v1', updated_at = datetime('now') WHERE preprint_id = 'xbaq8' AND version = 1 AND doi IS '10.31234/osf.io/xbaq8';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xchnz_v2', updated_at = datetime('now') WHERE preprint_id = 'xchnz' AND version = 2 AND doi IS '10.31234/osf.io/xchnz';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xe2rv_v2', updated_at = datetime('now') WHERE preprint_id = 'xe2rv' AND version = 2 AND doi IS '10.31234/osf.io/xe2rv';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xemwb_v2', updated_at = datetime('now') WHERE preprint_id = 'xemwb' AND version = 2 AND doi IS '10.31234/osf.io/xemwb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xgfp7_v1', updated_at = datetime('now') WHERE preprint_id = 'xgfp7' AND version = 1 AND doi IS '10.31234/osf.io/xgfp7';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xnt4d_v1', updated_at = datetime('now') WHERE preprint_id = 'xnt4d' AND version = 1 AND doi IS '10.31234/osf.io/xnt4d';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/xya7r_v2', updated_at = datetime('now') WHERE preprint_id = 'xya7r' AND version = 2 AND doi IS '10.31234/osf.io/xya7r';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/y39xu_v1', updated_at = datetime('now') WHERE preprint_id = 'y39xu' AND version = 1 AND doi IS '10.31234/osf.io/y39xu';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/y4whp_v1', updated_at = datetime('now') WHERE preprint_id = 'y4whp' AND version = 1 AND doi IS '10.31234/osf.io/y4whp';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/y8h4b_v2', updated_at = datetime('now') WHERE preprint_id = 'y8h4b' AND version = 2 AND doi IS '10.31234/osf.io/y8h4b';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/y8xqr_v1', updated_at = datetime('now') WHERE preprint_id = 'y8xqr' AND version = 1 AND doi IS '10.31234/osf.io/y8xqr';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/yectr_v2', updated_at = datetime('now') WHERE preprint_id = 'yectr' AND version = 2 AND doi IS '10.31234/osf.io/yectr';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/yfsgb_v1', updated_at = datetime('now') WHERE preprint_id = 'yfsgb' AND version = 1 AND doi IS '10.31234/osf.io/yfsgb';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ykbgj_v1', updated_at = datetime('now') WHERE preprint_id = 'ykbgj' AND version = 1 AND doi IS '10.31234/osf.io/ykbgj';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/ymh6q_v2', updated_at = datetime('now') WHERE preprint_id = 'ymh6q' AND version = 2 AND doi IS '10.31234/osf.io/ymh6q';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/yqa7g_v1', updated_at = datetime('now') WHERE preprint_id = 'yqa7g' AND version = 1 AND doi IS '10.31234/osf.io/yqa7g';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/z46st_v4', updated_at = datetime('now') WHERE preprint_id = 'z46st' AND version = 4 AND doi IS '10.31234/osf.io/z46st';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zn7vt_v1', updated_at = datetime('now') WHERE preprint_id = 'zn7vt' AND version = 1 AND doi IS '10.31234/osf.io/zn7vt';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zp6vk_v3', updated_at = datetime('now') WHERE preprint_id = 'zp6vk' AND version = 3 AND doi IS '10.31234/osf.io/zp6vk';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zphx9_v1', updated_at = datetime('now') WHERE preprint_id = 'zphx9' AND version = 1 AND doi IS '10.31234/osf.io/zphx9';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zq3fa_v1', updated_at = datetime('now') WHERE preprint_id = 'zq3fa' AND version = 1 AND doi IS '10.31234/osf.io/zq3fa';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zsr78_v1', updated_at = datetime('now') WHERE preprint_id = 'zsr78' AND version = 1 AND doi IS '10.31234/osf.io/zsr78';
--> statement-breakpoint
UPDATE preprint_versions SET doi = '10.31234/osf.io/zusyx_v4', updated_at = datetime('now') WHERE preprint_id = 'zusyx' AND version = 4 AND doi IS '10.31234/osf.io/zusyx';
