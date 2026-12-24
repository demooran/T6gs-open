'use strict';
'require view';
'require dom';
'require poll';
'require fs';
'require ui';
'require rpc';
'require uci';
'require form';
'require network';
'require firewall';
'require tools.widgets as widgets';


/*
document.querySelector('head').appendChild(E('link', {
	rel: 'stylesheet',
	type: 'text/css',
	href: L.resource('view/speedahmed/speed.css')
}));
*/

var passwordData = {
	pw1: '',
	pw2: ''
};

var callSetPassword = rpc.declare({
	object: 'luci',
	method: 'setPassword',
	params: [ 'username', 'password' ],
	expect: { result: false }
});

return view.extend({
	checkPassword: function(section_id, value) {
		var input = document.getElementById(this.cbid(section_id));
		var container = input ? input.closest('.cbi-value') : null;
		var strength = container ? container.querySelector('.cbi-value-description') : null;
		var strongRegex = new RegExp("^(?=.{8,})(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*\\W).*$", "g");
		var mediumRegex = new RegExp("^(?=.{7,})(((?=.*[A-Z])(?=.*[a-z]))|((?=.*[A-Z])(?=.*[0-9]))|((?=.*[a-z])(?=.*[0-9]))).*$", "g");
		var enoughRegex = new RegExp("(?=.{6,}).*", "g");

		if (strength && value.length) {
			if (!enoughRegex.test(value))
				strength.innerHTML = '%s: <span style="color:red">%s</span>'.format(_('قوة كلمة المرور'), _('تحتاج محارف أكثر'));
			else if (strongRegex.test(value))
				strength.innerHTML = '%s: <span style="color:green">%s</span>'.format(_('قوة كلمة المرور'), _('قوية'));
			else if (mediumRegex.test(value))
				strength.innerHTML = '%s: <span style="color:orange">%s</span>'.format(_('قوة كلمة المرور'), _('متوسطة'));
			else
				strength.innerHTML = '%s: <span style="color:red">%s</span>'.format(_('قوة كلمة المرور'), _('ضعيفة'));
		}
		else if (strength) {
			strength.textContent = '';
		}

		return true;
	},

	clearPasswordFields: function() {
		[ this.passwordNewOption, this.passwordConfirmOption ].forEach(function(option) {
			var widget = option ? option.getUIElement('default') : null;

			if (widget)
				widget.setValue('');
		});
	},

	syncWatchcatSettings: function() {
		var enabled = uci.get('wizard', 'default', 'isreboot') == '1';
		var rebootPeriod = uci.get('wizard', 'default', 'reboot_h') || '24h';
		var section = uci.sections('watchcat', 'watchcat')[0];
		var sectionId;

		if (enabled) {
			sectionId = section ? section['.name'] : uci.add('watchcat', 'watchcat');
			uci.set('watchcat', sectionId, 'period', rebootPeriod);
			uci.set('watchcat', sectionId, 'mode', 'periodic_reboot');
			uci.set('watchcat', sectionId, 'forcedelay', '30');
		}
		else if (section) {
			uci.remove('watchcat', section['.name']);
		}

		return uci.save();
	},

	handleSaveApply: function(ev, mode) {
		var oldIp = uci.get('wizard', 'default', 'lan_ipaddr');
		var ipOption = this.lanIpOption;
		var newIp = ipOption ? ipOption.formvalue('default') : null;

		return this.handleSave(ev).then(function() {
			ui.changes.apply(mode == '0');

			if (newIp && newIp != oldIp)
				ui.awaitReconnect(newIp);
		});
	},

	handleSave: function() {
		var map = document.querySelector('.cbi-map');
		var view = this;

		return dom.callClassMethod(map, 'save').then(function() {
			return view.syncWatchcatSettings();
		}).then(function() {
			if (!passwordData.pw1 && !passwordData.pw2)
				return;

			if (passwordData.pw1 != passwordData.pw2) {
				ui.addNotification(null, E('p', _('تأكيد كلمة المرور غير مطابق، لم يتم تغيير كلمة المرور.')), 'danger');
				return;
			}

			return L.resolveDefault(callSetPassword('root', passwordData.pw1), false).then(function(success) {
				if (success)
					ui.addNotification(null, E('p', _('تم تغيير كلمة مرور الجهاز بنجاح.')), 'info');
				else
					ui.addNotification(null, E('p', _('فشل تغيير كلمة مرور الجهاز.')), 'danger');

				passwordData.pw1 = '';
				passwordData.pw2 = '';
				view.clearPasswordFields();
			});
		});
	},

	load: function() {
		return Promise.all([
			uci.changes(),
			uci.load('network'),
			uci.load('wireless'),
			uci.load('wizard'),
			uci.load('system'),
			L.resolveDefault(uci.load('watchcat'), null),
			fs.stat('/etc/rc.button/reset').catch(function() { return null; })
		]);
	},

	render: function(data) {
		var m, s, o;
		var has_wifi = uci.sections('wireless', 'wifi-device').length > 0;
		var systemSection = uci.sections('system', 'system')[0];
		var period = uci.get('watchcat', '@watchcat[0]', 'period') || '';
		var resetEnabled = data[6] != null;
		passwordData.pw1 = '';
		passwordData.pw2 = '';

		m = new form.Map('wizard', _('الإعدادات السريعة'), _(''));
		
		s = m.section(form.NamedSection, 'default', 'wizard');
		s.addremove = false;
// start tab 
		if (has_wifi) {
			s.tab('wifisetup', _('واي فاي'), _(''));
		}
		s.tab('lansetup', _('ip و vlan'));
		s.tab('wan', _('تفعيل البرودباند (pppoe)'));
		s.tab('device', _('إعدادات الجهاز'));
		s.tab('reboot', _('إعادة التشغيل التلقائي'));
		s.tab('reset', _('زر الفرمتة'));
		// end tabs

		if (has_wifi) {
		o = s.taboption("wifisetup", form.ListValue, "wifi_mode", _("الوضع"));
			o.value("", _("اكسس"));
			o.value("wds_tx", _("WDS مرسل"));
			o.value("wds_rx", _("WDS مستقبل"));
			o.value("mesh_tx", _("Mesh"));
			o.default = "";
			o.poll = true;
			//o.cfgvalue = function(section_id){ return uci.get('wireless', '@wifi-iface[0]', 'mode') || ''; };
					o = s.taboption('wifisetup', form.Value, 'wifi_ssid', _('<abbr title="Extended Service Set Identifier">اسم الشبكة</abbr>'));
	

			//o = s.option(form.Value, 'wifi_ssid', _('<abbr title="Extended Service Set Identifier">اسم الشبكة</abbr>'),_('للمستخدمين'));
			o.datatype = 'maxlength(32)';
			o.poll = true;
			o.cfgvalue = function(section_id) {
				return uci.get('wireless', '@wifi-iface[0]', 'ssid') || '';
			};

			o = s.taboption('wifisetup', form.ListValue, 'additional_wifi_count', _('الشبكات الإضافية'), _('تُنشأ الأسماء تلقائيًا باللاحقات A وB وC.'));
			o.value('0', _('بدون شبكات إضافية'));
			o.value('1', _('شبكة إضافية واحدة'));
			o.value('2', _('شبكتان إضافيتان'));
			o.value('3', _('ثلاث شبكات إضافية'));
			o.default = '0';
			o.rmempty = false;
/*
			o = s.taboption("wifisetup", form.Value, "wifi_key", _("كلمة المرور (اتركها فارغة إذا كنت تريد بدون كلمة مرور)"));
			o.datatype = 'wpakey';
			o.password = true;
			o.poll = true;
			o.cfgvalue = function(section_id) {
				return uci.get('wireless', '@wifi-iface[0]', 'key') || '';
			};
*/

			var callFreqList = rpc.declare({
				object: 'iwinfo',
				method: 'freqlist',
				params: ['device'],
				expect: { results: [] }
			});

			var callTxPowerList = rpc.declare({
				object: 'iwinfo',
				method: 'txpowerlist',
				params: ['device'],
				expect: { results: [] }
			});

			var radios = uci.sections('wireless', 'wifi-device').map(function(dev) {
				return dev['.name'];
			});

			if (!radios.length) {
				return m.render();
			}

			var x = 0;
			radios.forEach(function(radio) {
				Promise.all([callFreqList(radio), callTxPowerList(radio)]).then(function(res) {
					var freqlist = res[0] || [];
					var txpowers = res[1] || [];

					var ccc = uci.get('wireless', radio, 'channel') || 'auto';
					var ttt = uci.get('wireless', radio, 'txpower') || 'default';

					var band2g = [];
					var band5g = [];

					var bandType = uci.get('wireless', radio, 'band') || 'default';

					freqlist.forEach(function(freq) {
						if (freq.band == 2)
							band2g.push([freq.channel, '%d (%d MHz)'.format(freq.channel, freq.mhz)]);
						else if (freq.band == 5)
							band5g.push([freq.channel, '%d (%d MHz)'.format(freq.channel, freq.mhz)]);
					});

					if (band2g.length) {
						o = s.taboption('wifisetup', form.ListValue, 'ch2g', _('اخترالقناة لتردد [2g]'));
						o.value('auto',_('Auto'));
						band2g.forEach(function(c) { o.value(c[0], c[1]); });
						o.poll = true;
						o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'channel') || 'auto'; };
					}
	
					if (band5g.length) {
						o = s.taboption('wifisetup', form.ListValue, 'ch5g', _('اخترالقناة لتردد [5g]'));
						o.value('auto',_('Auto'));
						band5g.forEach(function(c) { o.value(c[0], c[1]); });
						o.poll = true;
						o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'channel') || 'auto'; };
					}
	
					var power2g = [];
					var power5g = [];
					
					if (band5g.length) {
						txpowers.forEach(function(p) { if (p.dbm) power5g.push([p.dbm, p.dbm + ' dBm']); });
					}
					if (band2g.length) {
						txpowers.forEach(function(p) { if (p.dbm) power2g.push([p.dbm, p.dbm + ' dBm']); });
					}
	
						if(bandType == "2g"){
						if ((power2g.length && x==0) || (ttt == 'default' && x==0)) {
							x++;
							o = s.taboption('wifisetup', form.ListValue, 'pwr2g', _('اختر قوة البث لتردد [2g]'));
							o.value('default',_('Default'));
							power2g.forEach(function(p){ o.value(p[0], p[1]); });
							o.poll = true;
							o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'txpower') || 'default'; };
						}
					}
					if(bandType == "5g"){
						if (power5g.length || ttt == 'default') {
							o = s.taboption('wifisetup', form.ListValue, 'pwr5g', _('اختر قوة البث لتردد [5g]'));
							o.value('default',_('Default'));
							power5g.forEach(function(p){ o.value(p[0], p[1]); });
							o.poll = true;
							o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'txpower') || 'default'; };
						}
					}
				}).catch(function(err) {
					ui.addNotification(null, E('p', {}, _('خطأ أثناء جلب القنوات أو الطاقة للراديو: ') + radio));
					console.error(err);
				});
			});

			
			o = s.taboption("wifisetup", form.Value, "special_ssid", _("اسم البث"),_("(5g) wds او mesh حسب الاختيار"));
			o.depends({ wifi_mode: "mesh_tx" });
			o.depends({ wifi_mode: "mesh_rx" });
			o.depends({ wifi_mode: "wds_tx" });
			o.depends({ wifi_mode: "wds_rx" });
			//o.poll = true;
			//o.cfgvalue = function(section_id){ return uci.get('wireless', '@wifi-iface[0]', 'ssid') || ''; };

			o = s.taboption("wifisetup", form.Value, "special_key", _("كلمة المرور (اتركها فارغة إذا كنت تريد بدون كلمة مرور)"));
			o.datatype = 'wpakey';
			o.password = true;
			o.depends({ wifi_mode: "mesh_tx" });
			o.depends({ wifi_mode: "mesh_rx" });
			o.depends({ wifi_mode: "wds_tx" });
			o.depends({ wifi_mode: "wds_rx" });
			//o.poll = true;
		}

o = s.taboption('lansetup', form.Value, 'lan_ipaddr', _('IP'), _('بعد تغيير الايبي والحفظ قم بالدخول بالايبي الجديد'));
		this.lanIpOption = o;
		o.datatype = 'ip4addr';
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('network', 'lan', 'ipaddr') || '192.168.1.1'; };

		o = s.taboption('lansetup', form.Value, 'lan_netmask', _('netmask'));
		o.datatype = 'ip4addr';
		o.value('255.255.255.0');
		o.value('255.255.0.0');
		o.value('255.0.0.0');
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('network', 'lan', 'netmask') || '255.255.255.0'; };

		o = s.taboption("lansetup", form.Flag, "isVlan", _('إضافة فيلان'));
		o.rmempty = true;
		o.default = false;
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('wizard', 'default', 'isVlan') || 0; };

		o = s.taboption("lansetup", form.Value, "vlan_id", _('ID'));
		o.depends('isVlan', '1');
		o.datatype = 'range(1, 4094)';
		o.rmempty = true;
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('wizard', 'default', 'vlan_id') || ''; };
		
		o = s.taboption("lansetup", form.Flag, "wan_lan", _('اضافة منفذ (wan) الى البردج ') , _('عند تفعيل هذا الخيار سيتم استخدام كل المنافذ ك سويتش'));
		o.rmempty = true;
		o.depends('isppp', '0');
		o.default = false;
		

		o = s.taboption('wan', form.Flag, 'isppp', _('تفعيل PPPoE'), _('عند التفعيل سيتم تشغيل Dhcp تلقائيا'));
		o.default = '0';

		o = s.taboption('wan',form.Value, 'wan_pppoe_user', _('اسم المستخدم'));
		o.placeholder = 'user@isp';
		o.depends('isppp', '1');

		o = s.taboption('wan',form.Value, 'wan_pppoe_pass', _('كلمة المرور'));
			o.password = true;
			o.placeholder = '••••••••';
			o.depends('isppp', '1');

			o = s.taboption('device', form.Value, 'device_hostname', _('اسم الجهاز'), _('اسم الجهاز الذي يظهر داخل الشبكة وفي واجهة النظام.'));
			o.datatype = 'hostname';
			o.rmempty = false;
			o.cfgvalue = function() {
				return systemSection ? systemSection.hostname || '' : '';
			};
			o.write = function(section_id, value) {
				if (systemSection)
					uci.set('system', systemSection['.name'], 'hostname', value);
			};

			o = s.taboption('device', form.Value, 'password_new', _('كلمة المرور الجديدة'), ' ');
			o.password = true;
			o.rmempty = true;
			o.cfgvalue = function() {
				return '';
			};
			o.write = function(section_id, value) {
				passwordData.pw1 = value || '';
			};
			o.remove = function() {
				passwordData.pw1 = '';
			};
			o.validate = this.checkPassword;
			this.passwordNewOption = o;
			var passwordOption = o;

			o = s.taboption('device', form.Value, 'password_confirm', _('تأكيد كلمة المرور'));
			o.password = true;
			o.rmempty = true;
			o.cfgvalue = function() {
				return '';
			};
			o.write = function(section_id, value) {
				passwordData.pw2 = value || '';
			};
			o.remove = function() {
				passwordData.pw2 = '';
			};
			o.validate = function(section_id, value) {
				var password = passwordOption.formvalue(section_id) || '';

				if (password != (value || ''))
					return _('تأكيد كلمة المرور غير مطابق.');

				return true;
			};
			this.passwordConfirmOption = o;

			o = s.taboption('reboot', form.Flag, 'isreboot', _('تفعيل إعادة التشغيل التلقائي'));
			o.rmempty = true;
			o.default = '0';
			o.forcewrite = true;
			o.cfgvalue = function() {
				var wizardValue = uci.get('wizard', 'default', 'isreboot');

				return wizardValue != null ? wizardValue : (period ? '1' : '0');
			};

			o = s.taboption('reboot', form.ListValue, 'reboot_h', _('إعادة التشغيل كل'));
			o.depends('isreboot', '1');
			for (var index = 1; index <= 100; index++)
				o.value(index + 'h', index + ' ' + _('ساعة'));
			o.default = period || '24h';
			o.rmempty = false;
			o.forcewrite = true;
			o.cfgvalue = function() {
				return uci.get('wizard', 'default', 'reboot_h') || period || '24h';
			};

			o = s.taboption('reset', form.Flag, 'btn_reset_enable', _('تعطيل زر الفرمتة'), _('تعطيل زر Reset الفيزيائي الموجود في الجهاز.'));
			o.rmempty = true;
			o.default = '0';
			o.forcewrite = true;
			o.cfgvalue = function() {
				return resetEnabled ? '0' : '1';
			};
			
			return m.render();
	}
});
